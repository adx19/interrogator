"""The verdict, computed in code from saved scores. Weights and thresholds: config.py."""

import math
from collections.abc import Sequence
from dataclasses import dataclass

from core.interview import config
from core.judge import DIMENSIONS
from core.topics import TOPICS

_LABELS = {topic.id: topic.label for role in TOPICS.values() for topic in role}


def weighted_percent(role: str, answers: Sequence[dict[str, int]]) -> float:
    """Weighted mean score / 4 x 100 over the answers; main dimensions count double."""
    main = config.MAIN_DIMENSIONS[role]
    weights = {d: config.MAIN_WEIGHT if d in main else 1 for d in DIMENSIONS}
    total = sum(weights[d] * scores[d] for scores in answers for d in DIMENSIONS)
    best = sum(weights[d] * 4 for _ in answers for d in DIMENSIONS)
    return total / best * 100 if best else 0.0


def _pct(value: float) -> str:
    """Rounded down, so a score below a line never reads as on it."""
    return f"{math.floor(value)}%"


def _topics(topics: dict[str, float], names: list[str]) -> str:
    parts = [f"{_LABELS.get(t, t)} ({_pct(topics[t])})" for t in names]
    return " and ".join(parts)


def _scored(topics: dict[str, float], topic: str) -> str:
    return f"{_LABELS.get(topic, topic)} scored {_pct(topics[topic])}"


def _lowest(topics: dict[str, float], below: float | None = None) -> list[str]:
    """Up to two topics with the lowest scores (only those below `below`, if given)."""
    names = sorted(topics, key=lambda t: topics[t])
    if below is not None:
        names = [t for t in names if topics[t] < below]
    return names[:2]


def decide(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> tuple[str, str]:
    """(verdict, reason). bugfix is None when the session had no bug-fix question."""
    low_topics = _lowest(topics, config.FAIL_TOPIC)
    if overall < config.FAIL_OVERALL:
        return "fail", (
            f"Fail: overall score {_pct(overall)} is below {config.FAIL_OVERALL}%."
            f" Raising {_topics(topics, _lowest(topics))} would change the result."
        )
    if low_topics:
        return "fail", (
            f"Fail: {_scored(topics, low_topics[0])},"
            f" below the {config.FAIL_TOPIC}% minimum for any topic."
            f" Raising {_topics(topics, low_topics)} would change the result."
        )
    if bugfix is not None and bugfix < config.FAIL_BUGFIX:
        return "fail", (
            f"Fail: the bug fix scored {_pct(bugfix)}, below the {config.FAIL_BUGFIX}%"
            " minimum. A better bug fix would change the result."
        )
    weak_topics = _lowest(topics, config.PASS_TOPIC)
    if overall < config.PASS_OVERALL:
        return "waitlist", (
            f"Waitlist: overall score {_pct(overall)} is between {config.FAIL_OVERALL}%"
            f" and {config.PASS_OVERALL}%. Raising {_topics(topics, _lowest(topics))}"
            " would change the result."
        )
    if weak_topics:
        return "waitlist", (
            f"Waitlist: {_scored(topics, weak_topics[0])},"
            f" below the {config.PASS_TOPIC}% needed for Pass."
            f" Raising {_topics(topics, weak_topics)} would change the result."
        )
    if bugfix is not None and bugfix < config.PASS_BUGFIX:
        return "waitlist", (
            f"Waitlist: the bug fix scored {_pct(bugfix)}, below the"
            f" {config.PASS_BUGFIX}% needed for Pass. A better bug fix would change"
            " the result."
        )
    bug = "" if bugfix is None else f" and the bug fix scored {_pct(bugfix)}"
    return "pass", (
        f"Pass: overall score {_pct(overall)}, every topic at {config.PASS_TOPIC}% or"
        f" above{bug}. Falling below {config.PASS_TOPIC}% in"
        f" {_topics(topics, _lowest(topics))} would change the result."
    )


@dataclass(frozen=True)
class Gap:
    """One score that is below the line a Pass needs."""

    kind: str  # "overall", "topic" or "bugfix"
    label: str
    have: float
    need: int


def pass_gaps(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> list[Gap]:
    """Every score below its Pass line: overall first, then topics weakest first, then the
    bug fix. Empty exactly when decide() says Pass, because each Pass line is above its
    Fail line."""
    gaps: list[Gap] = []
    if overall < config.PASS_OVERALL:
        gaps.append(Gap("overall", "your overall score", overall, config.PASS_OVERALL))
    for topic in sorted(topics, key=lambda t: topics[t]):
        if topics[topic] < config.PASS_TOPIC:
            gaps.append(
                Gap(
                    "topic", _LABELS.get(topic, topic), topics[topic], config.PASS_TOPIC
                )
            )
    if bugfix is not None and bugfix < config.PASS_BUGFIX:
        gaps.append(Gap("bugfix", "the bug fix", bugfix, config.PASS_BUGFIX))
    return gaps


def pass_line(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> str | None:
    """What to raise to reach Pass, worked out from the same rules as decide(); None when
    there is nothing to raise. No model is involved."""
    parts = [
        f"raise {g.label} to {g.need}% or higher (now {_pct(g.have)})"
        for g in pass_gaps(overall, topics, bugfix)
    ]
    if not parts:
        return None
    if len(parts) == 1:
        joined = parts[0]
    elif len(parts) == 2:
        joined = f"{parts[0]} and {parts[1]}"
    else:
        joined = ", ".join(parts[:-1]) + f", and {parts[-1]}"
    return f"To move to Pass: {joined}."
