"""Interview questions grounded in the project's code. Pure functions: B13 stores the
questions and runs the session.
"""

import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Literal

import psycopg
from psycopg.rows import TupleRow
from pydantic import BaseModel, Field

from core.llm import LLM, LLMResponseError
from core.llm.prompts import (
    OPEN_OPENERS,
    follow_up_user,
    question_system,
    retry_note,
    standard_user,
)
from core.rag import RetrievedChunk, topic_chunks
from core.topics import TOPICS, Topic

MAX_ATTEMPTS = 3  # the first try and up to 2 regenerations, each a quota-checked call
MIN_LENGTH = 20
MAX_LENGTH = 250
YES_NO_OPENERS = {
    "is",
    "are",
    "do",
    "does",
    "did",
    "can",
    "could",
    "would",
    "should",
    "will",
}

_OPTION = re.compile(r"(?:^|[\s:])\(?(?:[A-Da-d]|\d{1,2})[).](?=\s)")
_OR = re.compile(r"\bor\b", re.IGNORECASE)
_ITEM = r"[\w.`'-]+(?: [\w.`'-]+)?"
_LIST = re.compile(rf"{_ITEM}, {_ITEM}, (?:and |or )?{_ITEM}")
# A second question joined on: ", and what ...", "and why ...", ", and would you ...".
_DOUBLE = re.compile(
    r"\band (?:also )?"
    r"(?:what|how|why|when|where|which|who|would|could|should|can|do|does|did)\b",
    re.IGNORECASE,
)
_HINT = re.compile(
    r"\b(?:such as|for example|for instance|e\.g\.|i\.e\.)", re.IGNORECASE
)
_SENTENCE_BREAK = re.compile(r"[.?!]\s+\S")
_PART = re.compile(r" \(part \d+\)$")


@dataclass(frozen=True)
class Turn:
    """One asked question and its answer; the weakest fields come from the judge."""

    question: str
    answer: str
    weakest_dimension: str | None = None
    weakest_reason: str | None = None


class GeneratedQuestion(BaseModel):
    question: str
    topic_id: str
    cited_chunk_ids: list[int] = Field(min_length=1, max_length=3)


class QuestionGenerationError(Exception):
    """No valid question after MAX_ATTEMPTS tries."""


def available_topics(
    conn: psycopg.Connection[TupleRow], project_id: uuid.UUID, role: str
) -> list[Topic]:
    """The role's topics with at least one match at or above the minimum score.
    Bug fixing is not a topic: it uses the bug-fix pool.
    """
    return [t for t in TOPICS[role] if topic_chunks(conn, project_id, t.id, 1)]


def _names(chunk: RetrievedChunk) -> set[str]:
    names = {chunk.file_path, PurePosixPath(chunk.file_path).name}
    if chunk.symbol:
        symbol = _PART.sub("", chunk.symbol)
        names |= {symbol, symbol.rsplit(".", 1)[-1]}
    return names


def _mentions(text: str, name: str) -> bool:
    return re.search(rf"(?<![\w.]){re.escape(name)}(?!\w)", text) is not None


def validate_question(
    question: GeneratedQuestion, topic: Topic, chunks: Sequence[RetrievedChunk]
) -> str | None:
    """None when the question is acceptable, else the rejection code (see REJECTIONS)."""
    text = question.question.strip()
    by_id = {chunk.id: chunk for chunk in chunks}
    if not MIN_LENGTH <= len(text) <= MAX_LENGTH:
        return "length"
    if _OPTION.search(text):
        return "options"
    if _OR.search(text):
        return "or_choice"
    if _LIST.search(text):
        return "list"
    if _HINT.search(text):
        return "hint"
    if "\n" in text or text.count("?") > 1 or _SENTENCE_BREAK.search(text):
        return "one_question"
    if not text.endswith(("?", ".")):
        return "one_question"
    if text.split(maxsplit=1)[0].lower() in YES_NO_OPENERS:
        return "yes_no"
    if not any(re.match(rf"{opener}\b", text) for opener in OPEN_OPENERS):
        return "not_open"
    if _DOUBLE.search(text):
        return "double_question"
    if any(chunk_id not in by_id for chunk_id in question.cited_chunk_ids):
        return "unknown_chunk"
    if question.topic_id != topic.id:
        return "wrong_topic"
    cited = [by_id[chunk_id] for chunk_id in question.cited_chunk_ids]
    if not any(_mentions(text, name) for chunk in cited for name in _names(chunk)):
        return "no_name"
    return None


def generate_question(
    llm: LLM,
    project_name: str,
    role: str,
    level: str,
    topic: Topic,
    chunks: Sequence[RetrievedChunk],
    history: Sequence[Turn],
    kind: Literal["standard", "follow_up"],
) -> GeneratedQuestion:
    """One question about chunks. standard: chunks are the topic's chunks and history
    the session so far. follow_up: history[-1] is the turn being followed up (with the
    judge's weakest dimension and reason); chunks are its cited chunks plus related ones.
    """
    system = question_system(role, level)
    if kind == "follow_up":
        last = history[-1]
        assert last.weakest_dimension and last.weakest_reason
        user = follow_up_user(
            project_name,
            topic,
            chunks,
            last.question,
            last.answer,
            last.weakest_dimension,
            last.weakest_reason,
        )
    else:
        user = standard_user(project_name, topic, chunks, [t.question for t in history])

    rejection: str | None = None
    for _ in range(MAX_ATTEMPTS):
        prompt = user if rejection is None else f"{user}\n\n{retry_note(rejection)}"
        try:
            question = llm.generate_json(system, prompt, GeneratedQuestion)
        except LLMResponseError:
            rejection = "malformed"
            continue
        rejection = validate_question(question, topic, chunks)
        if rejection is None:
            return question
    raise QuestionGenerationError(
        f"No valid question after {MAX_ATTEMPTS} attempts (last: {rejection})."
    )
