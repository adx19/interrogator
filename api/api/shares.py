"""Sharing a finished report by link.

The owner makes and revokes a share with the normal signed-in routes. Anyone with the link
reads it through GET /shared with the token in the X-Share-Token header, never in a URL,
so no request log of ours or the host's holds it: no sign-in, a rate limit per address, and
only what app.shared_report returns. The token is 32 random bytes; only its SHA-256 is
stored.
"""

import hashlib
import re
import secrets
import threading
import time
import uuid
from collections import defaultdict, deque
from typing import Annotated, Any

import psycopg
from core.interview.session import UserDB, summarise
from core.interview.verdict import pass_line
from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import JSONResponse

from api.database import read_shared_report, user_session
from api.errors import ApiError

router = APIRouter()
DB = Annotated[UserDB, Depends(user_session)]

PER_MINUTE = 30  # public reads per address per minute
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")  # token_urlsafe(32)
_NOT_FOUND = ApiError(
    404, "not_found", "This link does not exist or was turned off."
)  # one answer for unknown, malformed and revoked links


class RateLimiter:
    """A sliding one-minute window per address, in this process's memory. Enough for one
    small API instance; a restart forgets it, which only ever lets a request through."""

    def __init__(self, per_minute: int) -> None:
        self.per_minute = per_minute
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, key: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        with self._lock:
            hits = self._hits[key]
            while hits and hits[0] <= now - 60:
                hits.popleft()
            if len(hits) >= self.per_minute:
                return False
            hits.append(now)
            if len(self._hits) > 10_000:  # drop addresses that went quiet
                for stale in [
                    k for k, h in self._hits.items() if not h or h[-1] <= now - 60
                ]:
                    del self._hits[stale]
            return True

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


LIMITER = RateLimiter(PER_MINUTE)


def _client_address(request: Request) -> str:
    """The address the proxy saw. Render adds the connecting address at the end of
    X-Forwarded-For; anything a client puts before it is not trusted."""
    forwarded = request.headers.get("x-forwarded-for", "")
    last = forwarded.split(",")[-1].strip()
    if last:
        return last
    return request.client.host if request.client else "unknown"


def _digest(token: str) -> bytes:
    return hashlib.sha256(token.encode()).digest()


def _finished_session(conn: psycopg.Connection[Any], session_id: uuid.UUID) -> str:
    """The caller's session status, through RLS; 404 if it is not theirs."""
    row = conn.execute(
        "select status, verdict from app.interview_sessions where id = %s",
        (session_id,),
    ).fetchone()
    if row is None:
        raise ApiError(404, "session_not_found", "That interview was not found.")
    return "ok" if row[0] == "completed" and row[1] is not None else "unfinished"


@router.post("/sessions/{session_id}/share")
def create_share(session_id: uuid.UUID, db: DB, response: Response) -> dict[str, Any]:
    """Makes the link. The token is in this answer only; ask again and you get
    {"exists": true}, never the token."""
    token = secrets.token_urlsafe(32)
    with db.transaction() as conn:
        if _finished_session(conn, session_id) != "ok":
            raise ApiError(
                409, "not_finished", "Only a finished interview can be shared."
            )
        active = conn.execute(
            "select 1 from app.report_shares where session_id = %s"
            " and revoked_at is null",
            (session_id,),
        ).fetchone()
        if active is not None:
            return {"exists": True}
        try:
            conn.execute(
                "insert into app.report_shares (session_id, owner_id, token_hash)"
                " values (%s, auth.uid(), %s)",
                (session_id, _digest(token)),
            )
        except psycopg.errors.UniqueViolation:  # two requests at once
            return {"exists": True}
    response.status_code = 201
    return {"token": token}


@router.get("/sessions/{session_id}/share")
def share_status(session_id: uuid.UUID, db: DB) -> dict[str, bool]:
    with db.transaction() as conn:
        _finished_session(conn, session_id)  # 404 unless it is the caller's
        active = conn.execute(
            "select 1 from app.report_shares where session_id = %s"
            " and revoked_at is null",
            (session_id,),
        ).fetchone()
    return {"active": active is not None}


@router.delete("/sessions/{session_id}/share", status_code=204)
def revoke_share(session_id: uuid.UUID, db: DB) -> Response:
    with db.transaction() as conn:
        revoked = conn.execute(
            "update app.report_shares set revoked_at = now()"
            " where session_id = %s and revoked_at is null",
            (session_id,),
        )
        if revoked.rowcount == 0:
            raise ApiError(
                404, "share_not_found", "There is no active link to turn off."
            )
    return Response(status_code=204)


def _public(data: dict[str, Any]) -> dict[str, Any]:
    """The shared report from the database function's rows: percentages come from the
    same code as the owner's report."""
    answers = data["answers"]
    scored = [(a["kind"], a["topic"], a["scores"]) for a in answers]
    if data["bugfix"] is not None:
        scored.append(("bugfix", "bugfix", data["bugfix"]))
    overall, topics, dimensions, bugfix = summarise(data["role"], scored)
    verdict = data["verdict"]
    to_pass = (
        pass_line(overall, topics, bugfix) if verdict in ("fail", "waitlist") else None
    )
    return {
        "role": data["role"],
        "level": data["level"],
        "date": data["date"],
        "verdict": verdict,
        "verdict_reason": data["verdict_reason"],
        "to_pass": to_pass,
        "overall": overall,
        "topics": topics,
        "dimensions": dimensions,
        "bugfix": bugfix,
        "answers": [
            {
                "position": a["position"],
                "kind": a["kind"],
                "topic": a["topic"],
                "question": a["question"],
                "answer": a["answer"],
                "scores": {
                    d: {"score": a["scores"][d], "reason": a["reasons"][d]}
                    for d in a["scores"]
                },
                "flagged": a["flagged"],
            }
            for a in answers
        ],
    }


@router.get("/shared")
def get_shared_report(
    request: Request,
    token: Annotated[str | None, Header(alias="X-Share-Token")] = None,
) -> Response:
    """Public: no sign-in. A missing, unknown, malformed or revoked token all give the
    same 404."""
    if not LIMITER.allow(_client_address(request)):
        raise ApiError(
            429, "rate_limited", "Too many requests. Wait a minute and try again."
        )
    data = (
        read_shared_report(_digest(token))
        if token is not None and _TOKEN.fullmatch(token)
        else None
    )
    if data is None:
        raise _NOT_FOUND
    return JSONResponse(_public(data), headers={"X-Robots-Tag": "noindex"})
