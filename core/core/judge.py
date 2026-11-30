"""Scores one answer against the cited code. A pure function: B13 stores the result and
runs the session.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from pydantic import BaseModel, Field

from core.llm import LLM, LLMResponseError
from core.llm.prompts import judge_retry_note, judge_system, judge_user
from core.rag import RetrievedChunk

# The scored dimensions, in the order that also breaks ties in weakest_dimension.
# Adaptation (twist questions) is a Should item and not scored yet.
DIMENSIONS = ("correctness", "specificity", "trade_offs", "failure_modes")
MAX_ATTEMPTS = 2  # the first try and one retry with the reason


class DimensionScore(BaseModel):
    score: int = Field(ge=0, le=4)
    reason: str
    quote: str


class JudgeReply(BaseModel):
    correctness: DimensionScore
    specificity: DimensionScore
    trade_offs: DimensionScore
    failure_modes: DimensionScore


@dataclass(frozen=True)
class Judgement:
    """Scores in DIMENSIONS order. flagged: a quote still failed the check after the
    retry, so a person should look at this score."""

    scores: dict[str, DimensionScore]
    flagged: bool


class JudgeError(Exception):
    """The judge gave no reply that matched the schema."""


def _normal(text: str) -> str:
    return " ".join(text.split()).casefold()


def quote_appears(quote: str, answer: str) -> bool:
    """True when quote is in answer, ignoring case and runs of whitespace."""
    return _normal(quote) in _normal(answer)


def _bad_quote(reply: JudgeReply, answer: str) -> str | None:
    """The first dimension whose quote is not in the answer (empty is fine at 0)."""
    for name in DIMENSIONS:
        score: DimensionScore = getattr(reply, name)
        if not score.quote.strip():
            if score.score > 0:
                return name
        elif not quote_appears(score.quote, answer):
            return name
    return None


def judge_answer(
    llm: LLM,
    question: str,
    answer: str,
    cited_chunks: Sequence[RetrievedChunk],
    role: str,
    level: str,
) -> Judgement:
    """One judge call per attempt through the adapter (quota checked per attempt)."""
    system = judge_system(role, level)
    user = judge_user(question, answer, cited_chunks)
    note = ""
    reply: JudgeReply | None = None
    for _ in range(MAX_ATTEMPTS):
        try:
            reply = llm.generate_json(system, f"{user}{note}", JudgeReply)
        except LLMResponseError:
            reply = None
            note = f"\n\n{judge_retry_note('malformed')}"
            continue
        bad = _bad_quote(reply, answer)
        if bad is None:
            return _judgement(reply, flagged=False)
        note = f"\n\n{judge_retry_note('quote', bad)}"
    if reply is None:
        raise JudgeError(f"No valid judge reply after {MAX_ATTEMPTS} attempts.")
    return _judgement(reply, flagged=True)


def _judgement(reply: JudgeReply, flagged: bool) -> Judgement:
    return Judgement({name: getattr(reply, name) for name in DIMENSIONS}, flagged)


def weakest_dimension(judgement: Judgement) -> tuple[str, str]:
    """The lowest-scored dimension and its reason; ties go to the earlier dimension."""
    name = min(DIMENSIONS, key=lambda d: judgement.scores[d].score)
    return name, judgement.scores[name].reason
