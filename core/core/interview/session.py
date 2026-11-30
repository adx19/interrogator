"""The interview session engine, for the API's routes.

Every database step is its own short transaction as the signed-in user (RLS applies),
and no transaction is open while the LLM works: an answer is stored and committed, then
judged, then its evaluation is stored; the next question is generated, then stored.
If an LLM call fails in between, continue_session picks up where the session stopped.
"""

import json
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import psycopg
from psycopg.rows import TupleRow

from core.interview import config
from core.interview.verdict import decide, weighted_percent
from core.judge import DIMENSIONS, Judgement, judge_answer
from core.llm import LLM
from core.llm.gemini import MODEL_ID
from core.llm.prompts import JUDGE_PROMPT_VERSION
from core.questions import Turn, available_topics, generate_question
from core.quota import consume_llm_call, next_reset, pacific_day
from core.rag import RetrievedChunk, related_chunks, topic_chunks
from core.topics import TOPICS, Topic

ACKNOWLEDGEMENT = "Answer recorded."
COMPLETE_ACKNOWLEDGEMENT = "Answer recorded. The interview is complete."

MESSAGES = {
    "not_found": "Interview not found.",
    "project_not_found": "Project not found.",
    "project_not_ready": "This project is not ready yet.",
    "no_topics": "No interview topics were found in this project's code for this role.",
    "session_limit": (
        f"You have reached today's limit of {config.SESSIONS_PER_DAY} interviews."
    ),
    "abandoned": (
        f"This interview was closed after {config.IDLE_MINUTES} minutes without"
        " activity."
    ),
    "not_active": "This interview has ended.",
    "not_current": "Only the current question can be answered.",
    "too_long": f"Answers can be up to {config.MAX_ANSWER_CHARS:,} characters.",
}

_CHUNK_COLUMNS = (
    "id, file_path, symbol, kind, start_line, end_line, language, content, null::real"
)


@dataclass
class UserDB:
    """An autocommit connection plus the verified token claims of the signed-in user."""

    conn: psycopg.Connection[TupleRow]
    claims: dict[str, Any]

    @contextmanager
    def transaction(self) -> Iterator[psycopg.Connection[TupleRow]]:
        """One transaction as the user: role authenticated, the claims, search_path app."""
        assert self.conn.autocommit, "UserDB needs an autocommit connection"
        with self.conn.transaction():
            self.conn.execute("set local role authenticated")
            self.conn.execute(
                "select set_config('request.jwt.claims', %s, true),"
                " set_config('search_path', 'app', true)",
                (json.dumps(self.claims),),
            )
            yield self.conn


class SessionError(Exception):
    """A refused request; code for the API, message for the user."""

    def __init__(self, code: str) -> None:
        super().__init__(MESSAGES[code])
        self.code = code
        self.message = MESSAGES[code]


class SessionLimitError(SessionError):
    def __init__(self, reset_at: datetime) -> None:
        super().__init__("session_limit")
        self.reset_at = reset_at


@dataclass(frozen=True)
class QuestionOut:
    id: uuid.UUID
    position: int
    kind: str
    topic: str
    text: str


@dataclass(frozen=True)
class StartResult:
    session_id: uuid.UUID
    question: QuestionOut


@dataclass(frozen=True)
class AnswerResult:
    acknowledgement: str
    question: QuestionOut | None
    complete: bool


@dataclass(frozen=True)
class ReportAnswer:
    position: int
    kind: str
    topic: str
    question: str
    answer: str
    scores: dict[str, dict[str, Any]]  # dimension -> score, reason, quote
    flagged: bool


@dataclass(frozen=True)
class Report:
    status: str
    overall: float
    topics: dict[str, float]
    dimensions: dict[str, float]
    answers: list[ReportAnswer]
    verdict: str | None
    verdict_reason: str | None


@dataclass(frozen=True)
class _Session:
    id: uuid.UUID
    project_id: uuid.UUID
    project_name: str
    role: str
    level: str
    status: str
    last_activity_at: datetime


@dataclass(frozen=True)
class _Asked:
    id: uuid.UUID
    position: int
    kind: str
    topic: str
    text: str
    cited: list[int]
    answer_id: uuid.UUID | None
    answer: str | None
    scores: dict[str, int] | None
    rationale: dict[str, dict[str, str]] | None
    flagged: bool


def _now() -> datetime:
    return datetime.now(UTC)


def llm_quota(db: UserDB) -> Callable[[], int]:
    """The consume callback for GeminiClient: counts one call in its own committed
    transaction, so the usage row's lock is never held across an LLM call."""

    def consume() -> int:
        with db.transaction() as conn:
            return consume_llm_call(conn)

    return consume


def _topic(role: str, topic_id: str) -> Topic:
    return next(t for t in TOPICS[role] if t.id == topic_id)


def _topic_order(
    conn: psycopg.Connection[TupleRow], project_id: uuid.UUID, role: str
) -> list[Topic]:
    """The role's available topics by best match score, up to MAX_TOPICS."""
    best = {
        t.id: topic_chunks(conn, project_id, t.id, 1)[0].score or 0.0
        for t in available_topics(conn, project_id, role)
    }
    ordered = sorted(best, key=lambda t: -best[t])[: config.MAX_TOPICS]
    return [_topic(role, t) for t in ordered]


def _check_daily_limit(conn: psycopg.Connection[TupleRow], now: datetime) -> None:
    row = conn.execute(
        "select count(*) from app.interview_sessions"
        " where (created_at at time zone 'America/Los_Angeles')::date = %s",
        (pacific_day(now),),
    ).fetchone()
    assert row is not None
    if row[0] >= config.SESSIONS_PER_DAY:
        raise SessionLimitError(next_reset(now))


def start_session(
    db: UserDB,
    llm: LLM,
    project_id: uuid.UUID,
    role: str,
    level: str,
    now: Callable[[], datetime] = _now,
) -> StartResult:
    """Checks the project and the daily limit, generates the first question, then
    stores the session and the question together (so a failed LLM call leaves none)."""
    with db.transaction() as conn:
        row = conn.execute(
            "select name, status from app.projects where id = %s", (project_id,)
        ).fetchone()
        if row is None:
            raise SessionError("project_not_found")
        name, status = row
        if status != "ready":
            raise SessionError("project_not_ready")
        _check_daily_limit(conn, now())
        order = _topic_order(conn, project_id, role)
        if not order:
            raise SessionError("no_topics")
        chunks = topic_chunks(conn, project_id, order[0].id, config.TOPIC_CHUNKS)
        task = conn.execute(
            "select id from app.bugfix_tasks where project_id = %s and level = %s",
            (project_id, level),
        ).fetchone()

    generated = generate_question(
        llm, name, role, level, order[0], chunks, [], "standard"
    )

    with db.transaction() as conn:
        moment = now()
        _check_daily_limit(conn, moment)  # again: another start may have committed
        row = conn.execute(
            "insert into app.interview_sessions (owner_id, project_id, role, level,"
            " bugfix_task_id, created_at, last_activity_at)"
            " values (auth.uid(), %s, %s, %s, %s, %s, %s) returning id",
            (project_id, role, level, task[0] if task else None, moment, moment),
        ).fetchone()
        assert row is not None
        session_id = uuid.UUID(str(row[0]))
        question = _store_question(
            conn,
            session_id,
            1,
            "standard",
            order[0].id,
            None,
            generated.question,
            generated.cited_chunk_ids,
        )
    return StartResult(session_id, question)


def _store_question(
    conn: psycopg.Connection[TupleRow],
    session_id: uuid.UUID,
    position: int,
    kind: str,
    topic: str,
    parent_id: uuid.UUID | None,
    text: str,
    cited: list[int],
) -> QuestionOut:
    row = conn.execute(
        "insert into app.questions (session_id, owner_id, position, parent_id, kind,"
        " topic, text, cited_chunk_ids) values (%s, auth.uid(), %s, %s, %s, %s, %s, %s)"
        " returning id",
        (session_id, position, parent_id, kind, topic, text, cited),
    ).fetchone()
    assert row is not None
    return QuestionOut(uuid.UUID(str(row[0])), position, kind, topic, text)


def _load_session(
    conn: psycopg.Connection[TupleRow], session_id: uuid.UUID
) -> _Session:
    """The caller's session, locked for this transaction; RLS hides other users'."""
    row = conn.execute(
        "select s.id, s.project_id, p.name, s.role, s.level, s.status,"
        " s.last_activity_at from app.interview_sessions s"
        " join app.projects p on p.id = s.project_id where s.id = %s"
        " for update of s",
        (session_id,),
    ).fetchone()
    if row is None:
        raise SessionError("not_found")
    return _Session(*row)


def _abandon_if_idle(
    conn: psycopg.Connection[TupleRow], session: _Session, now: datetime
) -> bool:
    """Marks an active session idle for over IDLE_MINUTES as abandoned."""
    idle = now - session.last_activity_at > timedelta(minutes=config.IDLE_MINUTES)
    if session.status == "active" and idle:
        conn.execute(
            "update app.interview_sessions set status = 'abandoned' where id = %s",
            (session.id,),
        )
        return True
    return False


def _asked(conn: psycopg.Connection[TupleRow], session_id: uuid.UUID) -> list[_Asked]:
    rows = conn.execute(
        "select q.id, q.position, q.kind, q.topic, q.text, q.cited_chunk_ids, a.id,"
        " a.text, e.scores, e.rationale, coalesce(e.flagged, false)"
        " from app.questions q left join app.answers a on a.question_id = q.id"
        " left join app.evaluations e on e.answer_id = a.id"
        " where q.session_id = %s order by q.position",
        (session_id,),
    ).fetchall()
    return [_Asked(*row) for row in rows]


def submit_answer(
    db: UserDB,
    llm: LLM,
    session_id: uuid.UUID,
    question_id: uuid.UUID,
    text: str,
    now: Callable[[], datetime] = _now,
) -> AnswerResult:
    """Stores the answer to the current question, then judges it and moves on."""
    if len(text) > config.MAX_ANSWER_CHARS:
        raise SessionError("too_long")
    with db.transaction() as conn:
        session = _load_session(conn, session_id)
        abandoned = _abandon_if_idle(conn, session, now())
        if not abandoned:
            if session.status != "active":
                raise SessionError("not_active")
            asked = _asked(conn, session_id)
            current = asked[-1] if asked else None
            if current is None or current.id != question_id or current.answer_id:
                raise SessionError("not_current")
            try:
                conn.execute(
                    "insert into app.answers (question_id, owner_id, text)"
                    " values (%s, auth.uid(), %s)",
                    (question_id, text),
                )
            except psycopg.errors.UniqueViolation:
                raise SessionError("not_current") from None
            conn.execute(
                "update app.interview_sessions set last_activity_at = %s where id = %s",
                (now(), session_id),
            )
    if abandoned:
        raise SessionError("abandoned")
    return continue_session(db, llm, session_id, now)


def _chunks_by_id(
    conn: psycopg.Connection[TupleRow], project_id: uuid.UUID, ids: list[int]
) -> list[RetrievedChunk]:
    rows = conn.execute(
        f"select {_CHUNK_COLUMNS} from app.chunks where project_id = %s and id = any(%s)"
        " order by array_position(%s, id)",
        (project_id, ids, ids),
    ).fetchall()
    return [RetrievedChunk(*row) for row in rows]


def continue_session(
    db: UserDB, llm: LLM, session_id: uuid.UUID, now: Callable[[], datetime] = _now
) -> AnswerResult:
    """Judges the last answer if it has no evaluation yet, then asks the next question
    or completes the session. Safe to call again after an LLM error."""
    with db.transaction() as conn:
        session = _load_session(conn, session_id)
        abandoned = _abandon_if_idle(conn, session, now())
        asked = _asked(conn, session_id)
        active = session.status == "active" and not abandoned
        cited = (
            _chunks_by_id(conn, session.project_id, asked[-1].cited) if active else []
        )
        order = _topic_order(conn, session.project_id, session.role) if active else []
    if abandoned:
        raise SessionError("abandoned")
    if session.status != "active":
        raise SessionError("not_active")
    last = asked[-1]
    if last.answer is None:
        return AnswerResult("", _out(last), complete=False)

    if last.scores is None:
        judgement = judge_answer(
            llm, last.text, last.answer, cited, session.role, session.level
        )
        _store_evaluation(db, last, judgement)
        with db.transaction() as conn:
            asked = _asked(conn, session_id)
        last = asked[-1]

    step = _next_step(session, asked, order)
    if step is None:
        _complete(db, session, now())
        return AnswerResult(COMPLETE_ACKNOWLEDGEMENT, None, complete=True)

    kind, topic, turn = step
    with db.transaction() as conn:
        if kind == "follow_up":
            chunks = cited + related_chunks(
                conn, session.project_id, last.cited, config.RELATED_CHUNKS
            )
        else:
            chunks = topic_chunks(
                conn, session.project_id, topic.id, config.TOPIC_CHUNKS
            )
    history = [turn] if turn else [Turn(q.text, q.answer or "") for q in asked]
    generated = generate_question(
        llm,
        session.project_name,
        session.role,
        session.level,
        topic,
        chunks,
        history,
        kind,
    )
    with db.transaction() as conn:
        try:
            question = _store_question(
                conn,
                session_id,
                len(asked) + 1,
                kind,
                topic.id,
                last.id if kind == "follow_up" else None,
                generated.question,
                generated.cited_chunk_ids,
            )
        except psycopg.errors.UniqueViolation:
            raise SessionError("not_current") from None  # another call asked it first
    return AnswerResult(ACKNOWLEDGEMENT, question, complete=False)


def _out(q: _Asked) -> QuestionOut:
    return QuestionOut(q.id, q.position, q.kind, q.topic, q.text)


def _store_evaluation(db: UserDB, asked: _Asked, judgement: Judgement) -> None:
    scores = {d: s.score for d, s in judgement.scores.items()}
    rationale = {
        d: {"reason": s.reason, "quote": s.quote} for d, s in judgement.scores.items()
    }
    with db.transaction() as conn:
        conn.execute(
            "insert into app.evaluations (answer_id, owner_id, scores, rationale,"
            " judge_model, flagged) values (%s, auth.uid(), %s, %s, %s, %s)"
            " on conflict (answer_id) do nothing",
            (
                asked.answer_id,
                json.dumps(scores),
                json.dumps(rationale),
                f"{MODEL_ID} {JUDGE_PROMPT_VERSION}",
                judgement.flagged,
            ),
        )


def _next_step(
    session: _Session, asked: list[_Asked], order: list[Topic]
) -> tuple[Literal["standard", "follow_up"], Topic, Turn | None] | None:
    """A follow-up on the weakest expected dimension, else the next topic; None when
    the session is complete."""
    if len(asked) >= config.MAX_QUESTIONS:
        return None
    last = asked[-1]
    scores, rationale = last.scores, last.rationale
    assert scores is not None and rationale is not None
    expected = config.FOLLOW_UP_DIMENSIONS[session.level]
    weakest = min(expected, key=lambda d: scores[d])  # ties: earlier dimension
    follow_ups = sum(
        1 for q in asked if q.topic == last.topic and q.kind == "follow_up"
    )
    if (
        scores[weakest] <= config.FOLLOW_UP_AT_OR_BELOW
        and follow_ups < config.MAX_FOLLOW_UPS_PER_TOPIC
    ):
        turn = Turn(last.text, last.answer or "", weakest, rationale[weakest]["reason"])
        return "follow_up", _topic(session.role, last.topic), turn
    asked_topics = {q.topic for q in asked}
    remaining = [t for t in order if t.id not in asked_topics]
    if not remaining:
        return None
    return "standard", remaining[0], None


def _scores(
    session: _Session, asked: list[_Asked]
) -> tuple[float, dict[str, float], dict[str, float]]:
    """Overall %, per-topic % and per-dimension averages from the saved evaluations."""
    scored = [q for q in asked if q.scores is not None]
    all_scores = [q.scores for q in scored if q.scores is not None]
    overall = weighted_percent(session.role, all_scores)
    topics = {
        topic: weighted_percent(
            session.role, [q.scores for q in scored if q.topic == topic and q.scores]
        )
        for topic in dict.fromkeys(q.topic for q in scored)
    }
    dimensions = {
        d: sum(s[d] for s in all_scores) / len(all_scores) if all_scores else 0.0
        for d in DIMENSIONS
    }
    return overall, topics, dimensions


def _complete(db: UserDB, session: _Session, now: datetime) -> None:
    """Computes the verdict from the saved scores and closes the session."""
    with db.transaction() as conn:
        asked = _asked(conn, session.id)
        overall, topics, _ = _scores(session, asked)
        verdict, reason = decide(
            overall, topics, None
        )  # no bug-fix question before B15
        conn.execute(
            "update app.interview_sessions set status = 'completed', completed_at = %s,"
            " verdict = %s, verdict_reason = %s where id = %s and status = 'active'",
            (now, verdict, reason, session.id),
        )


def abandon_session(
    db: UserDB, session_id: uuid.UUID, now: Callable[[], datetime] = _now
) -> None:
    """An explicit leave: the session ends with no verdict."""
    with db.transaction() as conn:
        session = _load_session(conn, session_id)
        if session.status != "active":
            raise SessionError("not_active")
        conn.execute(
            "update app.interview_sessions set status = 'abandoned' where id = %s",
            (session_id,),
        )


def report(
    db: UserDB, session_id: uuid.UUID, now: Callable[[], datetime] = _now
) -> Report:
    """Read only from saved rows; nothing is judged again."""
    with db.transaction() as conn:
        session = _load_session(conn, session_id)
        if _abandon_if_idle(conn, session, now()):
            session = _load_session(conn, session_id)
        asked = _asked(conn, session_id)
        row = conn.execute(
            "select verdict, verdict_reason from app.interview_sessions where id = %s",
            (session_id,),
        ).fetchone()
    assert row is not None
    overall, topics, dimensions = _scores(session, asked)
    answers = [
        ReportAnswer(
            q.position,
            q.kind,
            q.topic,
            q.text,
            q.answer or "",
            {d: {"score": q.scores[d], **q.rationale[d]} for d in DIMENSIONS},
            q.flagged,
        )
        for q in asked
        if q.scores is not None and q.rationale is not None
    ]
    return Report(session.status, overall, topics, dimensions, answers, row[0], row[1])
