"""Interview session routes, on B13's engine. Each route runs short transactions as the
user (UserDB), so no transaction is open while Gemini works."""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import asdict
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

import psycopg
from core.interview import config
from core.interview.session import (
    SessionError,
    SessionLimitError,
    UserDB,
    abandon_idle_sessions,
    abandon_session,
    continue_session,
    llm_quota,
    report,
    start_session,
    submit_answer,
    topic_order,
)
from core.interview.verdict import weighted_percent
from core.judge import JudgeError
from core.llm import BUSY_MESSAGE, LLM, LLMBusyError, LLMError
from core.llm.gemini import GeminiClient
from core.questions import QuestionGenerationError
from core.quota import QuotaExceededError, next_reset, pacific_day
from fastapi import APIRouter, Depends, Response
from psycopg.rows import TupleRow
from pydantic import BaseModel, ConfigDict

from api.database import user_session
from api.errors import ApiError
from api.projects import MAX_NEW_PROJECTS_PER_DAY, MAX_PROJECTS

router = APIRouter()

MAX_ANSWERS_PER_MINUTE = 10

_STATUS = {
    "not_found": 404,
    "project_not_found": 404,
    "project_not_ready": 409,
    "no_topics": 409,
    "abandoned": 409,
    "not_active": 409,
    "not_current": 409,
    "too_long": 422,
}


def get_llm(db: Annotated[UserDB, Depends(user_session)]) -> LLM:
    """Gemini for this request; each call is counted in its own committed transaction."""
    return GeminiClient(consume=llm_quota(db))


@contextmanager
def _errors() -> Iterator[None]:
    """Turns engine and LLM errors into {"code", "message"} responses."""
    try:
        yield
    except SessionLimitError as exc:
        raise ApiError(
            429, exc.code, exc.message, extra={"reset_at": exc.reset_at.isoformat()}
        ) from None
    except SessionError as exc:
        code = "not_found" if exc.code == "project_not_found" else exc.code
        raise ApiError(_STATUS[exc.code], code, exc.message) from None
    except QuotaExceededError as exc:
        raise ApiError(
            429,
            "llm_quota",
            "Today's interview capacity is used up. It comes back at midnight Pacific time.",
            extra={"reset_at": exc.reset_at.isoformat()},
        ) from None
    except LLMBusyError:
        raise ApiError(503, "busy", BUSY_MESSAGE) from None
    except (LLMError, QuestionGenerationError, JudgeError):
        raise ApiError(
            503,
            "interviewer_error",
            "The interviewer could not continue. Try again in a minute.",
        ) from None


class NewSession(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: uuid.UUID
    role: Literal["backend", "frontend", "fullstack", "devops"]
    level: Literal["intern", "junior", "mid", "senior"]


class NewAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: uuid.UUID
    text: str


DB = Annotated[UserDB, Depends(user_session)]
Model = Annotated[LLM, Depends(get_llm)]


@router.post("/sessions", status_code=201)
def create_session(body: NewSession, db: DB, llm: Model) -> dict[str, Any]:
    # start_session checks the project is visible to the caller (RLS) before linking it.
    with _errors():
        started = start_session(db, llm, body.project_id, body.role, body.level)
    return {"session_id": started.session_id, "question": asdict(started.question)}


@router.get("/sessions")
def list_sessions(db: DB, project_id: uuid.UUID | None = None) -> list[dict[str, Any]]:
    """The caller's sessions (RLS), newest first, with the overall % of the topic
    answers so far (None before the first score)."""
    with db.transaction() as conn:
        abandon_idle_sessions(
            conn, datetime.now(UTC)
        )  # so the list never shows a stale "active"
        rows = conn.execute(
            "select s.id, s.project_id, p.name, s.role, s.level, s.status,"
            " s.created_at, s.verdict, coalesce(array_agg(e.scores)"
            "   filter (where e.scores is not null and q.kind <> 'bugfix'), '{}')"
            " from app.interview_sessions s join app.projects p on p.id = s.project_id"
            " left join app.questions q on q.session_id = s.id"
            " left join app.answers a on a.question_id = q.id"
            " left join app.evaluations e on e.answer_id = a.id"
            " where (%s::uuid is null or s.project_id = %s)"
            " group by s.id, p.name order by s.created_at desc",
            (project_id, project_id),
        ).fetchall()
    return [
        {
            "id": sid,
            "project_id": pid,
            "project_name": name,
            "role": role,
            "level": level,
            "status": status,
            "created_at": created_at,
            "overall": weighted_percent(role, scores) if scores else None,
            "verdict": verdict,
        }
        for sid, pid, name, role, level, status, created_at, verdict, scores in rows
    ]


def _topics(
    order: list[str], asked: list[tuple[str, str, bool]], has_bugfix: bool
) -> list[dict[str, str]]:
    """Each topic (in the order asked, then the ones still to come) as done, current or
    waiting; the bug fix last when the session has a task."""
    current = next((topic for topic, _, answered in asked if not answered), None)
    seen = list(dict.fromkeys(topic for topic, kind, _ in asked if kind != "bugfix"))
    ids = seen + [t for t in order if t not in seen]
    topics = [
        {
            "id": t,
            "state": "current" if t == current else "done" if t in seen else "waiting",
        }
        for t in ids
    ]
    if has_bugfix:
        fix = [answered for _, kind, answered in asked if kind == "bugfix"]
        state = "waiting" if not fix else "done" if fix[0] else "current"
        topics.append({"id": "bugfix", "state": state})
    return topics


@router.get("/sessions/{session_id}")
def get_session(session_id: uuid.UUID, db: DB) -> dict[str, Any]:
    with _errors():
        state = report(
            db, session_id
        )  # checks ownership; marks an idle session abandoned
    with db.transaction() as conn:
        row = conn.execute(
            # Bug-fix questions add the file, the buggy code and the symptom; the
            # original code and the expected fix are never selected.
            "select s.role, s.level, q.id, q.position, q.kind, q.topic, q.text,"
            " t.file_path, t.buggy_code, t.symptom, s.project_id, p.name, s.created_at,"
            " s.bugfix_task_id, q.cited_chunk_ids"
            " from app.interview_sessions s left join lateral ("
            "   select * from app.questions q where q.session_id = s.id"
            "   and not exists (select 1 from app.answers a where a.question_id = q.id)"
            "   order by q.position desc limit 1) q on true"
            " left join app.bugfix_tasks t on t.id = q.bugfix_task_id"
            " join app.projects p on p.id = s.project_id"
            " where s.id = %s",
            (session_id,),
        ).fetchone()
        assert row is not None
        project_id, cited_ids = row[10], row[14] or []
        asked = conn.execute(
            "select q.topic, q.kind, exists (select 1 from app.answers a"
            " where a.question_id = q.id) from app.questions q where q.session_id = %s"
            " order by q.position",
            (session_id,),
        ).fetchall()
        cited = conn.execute(
            "select file_path, start_line, end_line from app.chunks"
            " where project_id = %s and id = any(%s) order by array_position(%s, id)",
            (project_id, cited_ids, cited_ids),
        ).fetchall()
        order = [t.id for t in topic_order(conn, project_id, row[0])]
    (role, level, qid, position, kind, topic, text, file_path, buggy_code, symptom) = (
        row[:10]
    )
    follow_ups = [k for t, k, _ in asked if t == topic and k == "follow_up"]
    current = (
        {
            "id": qid,
            "position": position,
            "kind": kind,
            "topic": topic,
            "text": text,
            "file_path": file_path,
            "buggy_code": buggy_code,
            "symptom": symptom,
            "follow_up": len(follow_ups) if kind == "follow_up" else None,
            "cited": [
                {"file_path": f, "start_line": a, "end_line": b} for f, a, b in cited
            ],
        }
        if qid is not None and state.status == "active"
        else None
    )
    return {
        "id": session_id,
        "project_id": project_id,
        "project_name": row[11],
        "created_at": row[12],
        "questions_asked": len(asked),
        "topics": _topics(order, list(asked), row[13] is not None),
        "role": role,
        "level": level,
        "status": state.status,
        "verdict": state.verdict,
        "verdict_reason": state.verdict_reason,
        "question": current,
    }


@router.post("/sessions/{session_id}/answers")
def post_answer(
    session_id: uuid.UUID, body: NewAnswer, db: DB, llm: Model
) -> dict[str, Any]:
    with db.transaction() as conn:  # RLS: counts only the caller's answers
        row = conn.execute(
            "select count(*) from app.answers"
            " where submitted_at > now() - interval '1 minute'"
        ).fetchone()
    assert row is not None
    if row[0] >= MAX_ANSWERS_PER_MINUTE:
        raise ApiError(
            429,
            "answer_rate_limit",
            "Too many answers in a minute. Wait a moment and try again.",
        )
    with _errors():
        result = submit_answer(db, llm, session_id, body.question_id, body.text)
    return asdict(result)


@router.post("/sessions/{session_id}/continue")
def post_continue(session_id: uuid.UUID, db: DB, llm: Model) -> dict[str, Any]:
    with _errors():
        return asdict(continue_session(db, llm, session_id))


@router.post("/sessions/{session_id}/abandon", status_code=204)
def post_abandon(session_id: uuid.UUID, db: DB) -> Response:
    with _errors():
        abandon_session(db, session_id)
    return Response(status_code=204)


@router.get("/sessions/{session_id}/report")
def get_report(session_id: uuid.UUID, db: DB) -> dict[str, Any]:
    with _errors():
        return asdict(report(db, session_id))


def sessions_today(conn: psycopg.Connection[TupleRow], now: datetime) -> int:
    """The caller's sessions started on the current Pacific day (RLS)."""
    row = conn.execute(
        "select count(*) from app.interview_sessions"
        " where (created_at at time zone 'America/Los_Angeles')::date = %s",
        (pacific_day(now),),
    ).fetchone()
    assert row is not None
    return int(row[0])


@router.get("/usage")
def get_usage(db: DB) -> dict[str, Any]:
    now = datetime.now(UTC)
    with db.transaction() as conn:
        sessions = sessions_today(conn, now)
        calls = conn.execute(
            "select app.llm_calls_today(), app.llm_daily_cap(), app.projects_today(),"
            " (select count(*) from app.projects)"
        ).fetchone()
    assert calls is not None
    return {
        "sessions_today": sessions,
        "sessions_limit": config.SESSIONS_PER_DAY,
        "llm_calls_today": calls[0],
        "llm_calls_limit": calls[1],
        "projects_today": calls[2],
        "projects_today_limit": MAX_NEW_PROJECTS_PER_DAY,
        "projects_kept": calls[3],
        "projects_kept_limit": MAX_PROJECTS,
        "reset_at": next_reset(now).isoformat(),
    }
