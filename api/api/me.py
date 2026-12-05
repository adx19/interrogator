"""The signed-in user's account: profile, preferences and interview stats."""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from core.interview import config
from core.interview.session import UserDB, report
from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, model_validator

from api.database import user_session
from api.sessions import sessions_today

router = APIRouter()
DB = Annotated[UserDB, Depends(user_session)]

STATS_SESSIONS = 20  # the stats read the newest 20 finished sessions


class PreferencesPatch(BaseModel):
    """Only the fields sent change. A null role or level clears the default."""

    model_config = ConfigDict(extra="forbid")

    theme: Literal["light", "dark", "system"] = "system"
    default_role: Literal["backend", "frontend", "fullstack", "devops"] | None = None
    default_level: Literal["intern", "junior", "mid", "senior"] | None = None

    @model_validator(mode="after")
    def something_is_sent(self) -> "PreferencesPatch":
        if not self.model_fields_set:
            raise ValueError("nothing to change")
        return self


def _name(claims: dict[str, Any]) -> str:
    """A display name for a new profile row, from what the sign-in provider sent."""
    meta = claims.get("user_metadata") or {}
    email = str(claims.get("email") or "")
    return str(meta.get("full_name") or meta.get("name") or email.split("@")[0])[:100]


@router.get("/me")
def get_me(db: DB) -> dict[str, Any]:
    now = datetime.now(UTC)
    with db.transaction() as conn:
        # No owner filter on purpose: RLS returns only the signed-in user's profile.
        row = conn.execute(
            "select display_name, theme, default_role, default_level from app.profiles"
        ).fetchone()
        today = sessions_today(conn, now)
    return {
        "user_id": db.claims["sub"],
        "display_name": row[0] if row else None,
        "email": db.claims.get("email"),
        "provider": (db.claims.get("app_metadata") or {}).get("provider"),
        "preferences": {
            "theme": row[1] if row else "system",
            "default_role": row[2] if row else None,
            "default_level": row[3] if row else None,
        },
        "usage": {"sessions_today": today, "sessions_limit": config.SESSIONS_PER_DAY},
    }


@router.patch("/me/preferences")
def update_preferences(body: PreferencesPatch, db: DB) -> dict[str, Any]:
    sent = {name: getattr(body, name) for name in body.model_fields_set}
    # The column names come from the model's own fields, never from the request.
    assignments = ", ".join(f"{name} = %s" for name in sent)
    with db.transaction() as conn:
        conn.execute(
            "insert into app.profiles (id, display_name) values (auth.uid(), %s)"
            " on conflict (id) do nothing",
            (_name(db.claims),),
        )
        row = conn.execute(
            f"update app.profiles set {assignments} where id = auth.uid()"
            " returning theme, default_role, default_level",
            tuple(sent.values()),
        ).fetchone()
    assert row is not None
    return {"theme": row[0], "default_role": row[1], "default_level": row[2]}


@router.post("/me/deletion-request", status_code=202)
def request_account_deletion(db: DB) -> dict[str, bool]:
    """Records that the caller wants their account deleted. The worker, which holds the
    service key, deletes the data and the sign-in user. A second request while one is
    waiting changes nothing."""
    with db.transaction() as conn:
        row = conn.execute("select app.request_account_deletion()").fetchone()
    assert row is not None
    return {"requested": bool(row[0])}


@router.get("/me/stats")
def get_stats(db: DB) -> dict[str, Any]:
    with db.transaction() as conn:
        total = conn.execute(
            "select count(*) from app.interview_sessions where status = 'completed'"
        ).fetchone()
        recent = conn.execute(
            "select id, verdict from app.interview_sessions where status = 'completed'"
            " order by completed_at desc nulls last limit %s",
            (STATS_SESSIONS,),
        ).fetchall()
    assert total is not None
    # report() reads the saved scores; nothing is judged again.
    reports = [report(db, session_id) for session_id, _ in recent]
    topics: dict[str, list[float]] = {}
    for item in reports:
        for topic, value in item.topics.items():
            topics.setdefault(topic, []).append(value)
    averages = {topic: sum(v) / len(v) for topic, v in topics.items()}
    return {
        "interviews_done": total[0],
        "average_score": (
            sum(r.overall for r in reports) / len(reports) if reports else None
        ),
        "latest_verdict": recent[0][1] if recent else None,
        "weakest_topic": min(sorted(averages), key=averages.__getitem__)
        if averages
        else None,
    }
