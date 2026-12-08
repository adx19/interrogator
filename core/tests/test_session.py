import json
import re
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import psycopg
import pytest
from psycopg.pq import TransactionStatus
from psycopg.rows import TupleRow

from core.interview import config
from core.interview.session import (
    ACKNOWLEDGEMENT,
    COMPLETE_ACKNOWLEDGEMENT,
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
)
from core.interview.verdict import weighted_percent
from core.judge import DIMENSIONS, DimensionScore, JudgeReply
from core.llm import LLMBusyError
from core.questions import GeneratedQuestion
from core.quota import next_reset
from core.topics import TOPICS

BACKEND = [t.id for t in TOPICS["backend"]]  # 5 topics
ZERO = "[" + ",".join(["0"] * 384) + "]"
CHUNK = re.compile(r"Chunk id (\d+):\n<<<UNTRUSTED [0-9a-f]{32}>>>\n([^,]+),")
TOPIC_ID = re.compile(r"^Topic id: (\S+)$", re.MULTILINE)
ANSWER = re.compile(
    r"(?:Candidate's answer|Submitted code):\n<<<UNTRUSTED ([0-9a-f]{32})>>>\n(.*?)"
    r"\n<<<END UNTRUSTED \1>>>",
    re.DOTALL,
)
PRAISE = re.compile(
    r"\b(great|good|excellent|nice|well done|perfect|impressive|correct|awesome)\b",
    re.IGNORECASE,
)


class Clock:
    def __init__(self) -> None:
        self.value = datetime(2026, 11, 30, 18, 0, tzinfo=UTC)  # 10:00 Pacific

    def __call__(self) -> datetime:
        return self.value

    def advance(self, **delta: float) -> None:
        self.value += timedelta(**delta)


Scores = dict[str, int]


@dataclass
class FakeLLM:
    """Answers both prompts; fails the test if a transaction is open during a call."""

    conn: psycopg.Connection[TupleRow]
    scores: Callable[[int], Scores] = lambda _: {d: 3 for d in DIMENSIONS}
    fail_questions: int = 0
    judge_calls: int = 0
    question_prompts: list[str] = field(default_factory=list)
    last_judge_prompt: str = ""
    last_model: str = "gemini-3.1-flash-lite"  # what the real client reports

    def generate_json(self, system: str, user: str, response_schema: type[Any]) -> Any:
        assert self.conn.info.transaction_status == TransactionStatus.IDLE, (
            "a transaction is open during an LLM call"
        )
        if response_schema is GeneratedQuestion:
            if self.fail_questions:
                self.fail_questions -= 1
                raise LLMBusyError()
            self.question_prompts.append(user)
            chunk_id, path = CHUNK.findall(user)[0]
            topic = TOPIC_ID.findall(user)[0]
            return GeneratedQuestion(
                question=f"How does {path} handle its part of the work?",
                topic_id=topic,
                cited_chunk_ids=[int(chunk_id)],
            )
        assert response_schema is JudgeReply
        self.last_judge_prompt = user
        answer = ANSWER.findall(user)[0][1]
        scores = self.scores(self.judge_calls)
        self.judge_calls += 1
        return JudgeReply(
            **{
                d: DimensionScore(
                    score=s, reason=f"{d} reason {s}", quote=answer if s else ""
                )
                for d, s in scores.items()
            }
        )


def low(n: int = 1, dimension: str = "correctness") -> Scores:
    return {d: (n if d == dimension else 3) for d in DIMENSIONS}


def add_user(conn: psycopg.Connection[TupleRow]) -> uuid.UUID:
    user_id = uuid.uuid4()
    conn.execute("insert into auth.users (id) values (%s)", (user_id,))
    return user_id


def add_project(
    conn: psycopg.Connection[TupleRow], owner: uuid.UUID, status: str = "ready"
) -> uuid.UUID:
    """A project with one chunk per backend topic; topic scores fall in BACKEND order."""
    row = conn.execute(
        "insert into app.projects (owner_id, name, source_type, status)"
        " values (%s, 'demo', 'zip', %s) returning id",
        (owner, status),
    ).fetchone()
    assert row is not None
    project = uuid.UUID(str(row[0]))
    for rank, topic in enumerate(BACKEND):
        chunk = conn.execute(
            "insert into app.chunks (project_id, owner_id, file_path, symbol, kind,"
            " start_line, end_line, language, content, embedding)"
            " values (%s, %s, %s, %s, 'function', 1, 5, 'python', %s, %s) returning id",
            (
                project,
                owner,
                f"app/{topic}.py",
                f"{topic}_main",
                f"def {topic}_main(): pass",
                ZERO,
            ),
        ).fetchone()
        assert chunk is not None
        conn.execute(
            "insert into app.topic_matches (project_id, owner_id, topic_id, chunk_id, rank,"
            " score) values (%s, %s, %s, %s, 1, %s)",
            (project, owner, topic, chunk[0], 0.70 - rank * 0.01),
        )
    return project


@dataclass
class World:
    url: str
    admin: psycopg.Connection[TupleRow]
    user: uuid.UUID
    project: uuid.UUID
    db: UserDB
    clock: Clock

    def as_user(self, user: uuid.UUID) -> UserDB:
        conn = psycopg.connect(self.url, autocommit=True)
        return UserDB(conn, {"sub": str(user), "role": "authenticated"})


@pytest.fixture
def world(database_url: str) -> Iterator[World]:
    with psycopg.connect(database_url, autocommit=True) as admin:
        user = add_user(admin)
        project = add_project(admin, user)
        with psycopg.connect(database_url, autocommit=True) as conn:
            db = UserDB(conn, {"sub": str(user), "role": "authenticated"})
            yield World(database_url, admin, user, project, db, Clock())


def start(w: World, llm: FakeLLM, level: str = "junior", role: str = "backend") -> Any:
    return start_session(w.db, llm, w.project, role, level, now=w.clock)


def answer_all(w: World, llm: FakeLLM, session_id: uuid.UUID, first: Any) -> list[Any]:
    """Answers every question until the session completes; returns each step."""
    steps = []
    question = first
    while question is not None:
        step = submit_answer(
            w.db,
            llm,
            session_id,
            question.id,
            f"answer to {question.position}",
            now=w.clock,
        )
        steps.append(step)
        question = step.question
    return steps


def questions(w: World, session_id: uuid.UUID) -> list[tuple[Any, ...]]:
    return w.admin.execute(
        "select position, kind, topic, parent_id is not null from app.questions"
        " where session_id = %s order by position",
        (session_id,),
    ).fetchall()


def session_row(w: World, session_id: uuid.UUID) -> tuple[Any, ...]:
    row = w.admin.execute(
        "select status, verdict, verdict_reason, completed_at from app.interview_sessions"
        " where id = %s",
        (session_id,),
    ).fetchone()
    assert row is not None
    return tuple(row)


def test_full_eight_question_session(world: World) -> None:
    pattern = [low(), {}, low(), {}, low(), {}, {}, {}]
    llm = FakeLLM(world.db.conn, lambda i: pattern[i] or low(3))
    started = start(world, llm)

    steps = answer_all(world, llm, started.session_id, started.question)

    assert questions(world, started.session_id) == [
        (1, "standard", BACKEND[0], False),
        (2, "follow_up", BACKEND[0], True),
        (3, "standard", BACKEND[1], False),
        (4, "follow_up", BACKEND[1], True),
        (5, "standard", BACKEND[2], False),
        (6, "follow_up", BACKEND[2], True),
        (7, "standard", BACKEND[3], False),
        (8, "standard", BACKEND[4], False),
    ]
    assert len(steps) == 8 and steps[-1].complete and steps[-1].question is None
    status, verdict, reason, completed_at = session_row(world, started.session_id)
    assert status == "completed" and verdict in ("pass", "waitlist", "fail")
    assert reason and completed_at is not None


def test_session_completes_when_no_topics_are_left(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)

    steps = answer_all(world, llm, started.session_id, started.question)

    assert [q[2] for q in questions(world, started.session_id)] == BACKEND
    assert len(steps) == 5 and steps[-1].complete
    assert session_row(world, started.session_id)[:2] == (
        "completed",
        "pass",
    )  # all 3s: 75%


def test_at_most_two_follow_ups_per_topic(world: World) -> None:
    llm = FakeLLM(world.db.conn, lambda _: low(0))
    started = start(world, llm)

    answer_all(world, llm, started.session_id, started.question)

    kinds = [(q[1], q[2]) for q in questions(world, started.session_id)]
    assert kinds[:4] == [
        ("standard", BACKEND[0]),
        ("follow_up", BACKEND[0]),
        ("follow_up", BACKEND[0]),
        ("standard", BACKEND[1]),
    ]
    assert len(kinds) == config.MAX_QUESTIONS


def test_intern_failure_modes_zero_triggers_nothing(world: World) -> None:
    llm = FakeLLM(world.db.conn, lambda _: low(0, "failure_modes"))
    started = start(world, llm, level="intern")

    step = submit_answer(
        world.db, llm, started.session_id, started.question.id, "x", now=world.clock
    )

    assert step.question is not None and step.question.kind == "standard"
    assert step.question.topic == BACKEND[1]


def test_intern_low_correctness_does_trigger_a_follow_up(world: World) -> None:
    llm = FakeLLM(world.db.conn, lambda _: low(1, "correctness"))
    started = start(world, llm, level="intern")

    step = submit_answer(
        world.db, llm, started.session_id, started.question.id, "x", now=world.clock
    )

    assert step.question is not None and step.question.kind == "follow_up"


def test_follow_up_is_on_the_weakest_expected_dimension(world: World) -> None:
    scores = {"correctness": 3, "specificity": 2, "trade_offs": 1, "failure_modes": 0}
    llm = FakeLLM(world.db.conn, lambda _: scores)
    started = start(world, llm, level="junior")  # junior does not expect failure_modes

    submit_answer(
        world.db, llm, started.session_id, started.question.id, "x", now=world.clock
    )

    follow_up_prompt = llm.question_prompts[-1]
    assert "lowest on trade_offs" in follow_up_prompt
    assert "trade_offs reason 1" in follow_up_prompt


def refused(call: Callable[[], Any]) -> str:
    with pytest.raises(SessionError) as caught:
        call()
    return caught.value.code


def test_out_of_order_repeated_or_too_long_answers_are_refused(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    sid, first = started.session_id, started.question

    def submit(qid: uuid.UUID, text: str = "x") -> Any:
        return submit_answer(world.db, llm, sid, qid, text, now=world.clock)

    second = submit(first.id).question
    assert second is not None

    assert refused(lambda: submit(first.id)) == "not_current"  # already answered
    assert refused(lambda: submit(uuid.uuid4())) == "not_current"
    assert (
        refused(lambda: submit(second.id, "y" * (config.MAX_ANSWER_CHARS + 1)))
        == "too_long"
    )
    assert submit(second.id, "y" * config.MAX_ANSWER_CHARS).question is not None
    assert refused(lambda: submit(second.id)) == "not_current"  # repeated


def test_answer_saved_by_a_parallel_submit_refuses_the_second(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    world.admin.execute(
        "insert into app.answers (question_id, owner_id, text) values (%s, %s, 'first')",
        (started.question.id, world.user),
    )

    assert (
        refused(
            lambda: submit_answer(
                world.db,
                llm,
                started.session_id,
                started.question.id,
                "x",
                now=world.clock,
            )
        )
        == "not_current"
    )


def test_third_session_on_the_same_pacific_day_is_refused(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    start(world, llm)
    world.clock.advance(hours=13)  # 23:00 Pacific, same day
    start(world, llm)

    with pytest.raises(SessionLimitError) as caught:
        start(world, llm)
    assert caught.value.code == "session_limit"
    assert caught.value.reset_at == next_reset(world.clock())

    world.clock.advance(hours=1, minutes=1)  # past midnight Pacific
    assert start(world, llm).question is not None


def test_idle_session_is_abandoned_on_the_next_answer(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    world.clock.advance(minutes=config.IDLE_MINUTES, seconds=1)

    code = refused(
        lambda: submit_answer(
            world.db, llm, started.session_id, started.question.id, "x", now=world.clock
        )
    )

    assert code == "abandoned"
    assert session_row(world, started.session_id)[:3] == ("abandoned", None, None)
    assert report(world.db, started.session_id, now=world.clock).verdict is None


def test_exactly_thirty_minutes_idle_is_still_active(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    world.clock.advance(minutes=config.IDLE_MINUTES)

    step = submit_answer(
        world.db, llm, started.session_id, started.question.id, "x", now=world.clock
    )

    assert step.question is not None


def test_report_also_abandons_an_idle_session(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    world.clock.advance(minutes=45)

    result = report(world.db, started.session_id, now=world.clock)

    assert result.status == "abandoned" and result.verdict is None


def test_listing_abandons_every_idle_session_but_not_the_one_exactly_at_the_limit(
    world: World,
) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    world.clock.advance(minutes=config.IDLE_MINUTES)

    with world.db.transaction() as conn:
        at_the_limit = abandon_idle_sessions(conn, world.clock())
    assert at_the_limit == 0
    assert session_row(world, started.session_id)[0] == "active"

    world.clock.advance(seconds=1)
    with world.db.transaction() as conn:
        past_the_limit = abandon_idle_sessions(conn, world.clock())
    assert past_the_limit == 1
    assert session_row(world, started.session_id)[:3] == ("abandoned", None, None)


def test_abandoning_idle_sessions_leaves_finished_ones_alone(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    abandon_session(world.db, started.session_id, now=world.clock)
    world.clock.advance(hours=2)

    with world.db.transaction() as conn:
        count = abandon_idle_sessions(conn, world.clock())

    assert count == 0  # already abandoned: not counted again


def test_explicit_abandon(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)

    abandon_session(world.db, started.session_id, now=world.clock)

    assert session_row(world, started.session_id)[:2] == ("abandoned", None)
    assert (
        refused(
            lambda: submit_answer(
                world.db,
                llm,
                started.session_id,
                started.question.id,
                "x",
                now=world.clock,
            )
        )
        == "not_active"
    )
    assert (
        refused(lambda: abandon_session(world.db, started.session_id, now=world.clock))
        == "not_active"
    )


def test_report_matches_the_saved_scores_exactly(world: World) -> None:
    pattern = [
        low(1),
        low(2, "trade_offs"),
        low(0, "specificity"),
        low(3),
        low(4),
        low(2),
        low(3),
    ]
    llm = FakeLLM(world.db.conn, lambda i: pattern[i])
    started = start(world, llm)
    answer_all(world, llm, started.session_id, started.question)

    result = report(world.db, started.session_id, now=world.clock)

    saved = world.admin.execute(
        "select q.position, q.topic, a.text, e.scores, e.rationale, e.flagged"
        " from app.questions q join app.answers a on a.question_id = q.id"
        " join app.evaluations e on e.answer_id = a.id where q.session_id = %s"
        " order by q.position",
        (started.session_id,),
    ).fetchall()
    assert [
        (a.position, a.topic, a.answer, a.scores, a.flagged) for a in result.answers
    ] == [
        (
            pos,
            topic,
            text,
            {d: {"score": scores[d], **rationale[d]} for d in DIMENSIONS},
            flagged,
        )
        for pos, topic, text, scores, rationale, flagged in saved
    ]
    all_scores = [row[3] for row in saved]
    assert result.overall == pytest.approx(weighted_percent("backend", all_scores))
    for topic in {row[1] for row in saved}:
        topic_scores = [row[3] for row in saved if row[1] == topic]
        assert result.topics[topic] == pytest.approx(
            weighted_percent("backend", topic_scores)
        )
    for d in DIMENSIONS:
        assert result.dimensions[d] == pytest.approx(
            sum(s[d] for s in all_scores) / len(all_scores)
        )
    status, verdict, reason, _ = session_row(world, started.session_id)
    assert (result.status, result.verdict, result.verdict_reason) == (
        status,
        verdict,
        reason,
    )
    assert llm.judge_calls == len(saved)  # the report judged nothing again


def test_acknowledgements_are_neutral(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    steps = answer_all(world, llm, started.session_id, started.question)

    texts = {step.acknowledgement for step in steps}
    assert texts == {ACKNOWLEDGEMENT, COMPLETE_ACKNOWLEDGEMENT}
    for text in texts:
        assert not PRAISE.search(text), text


def test_user_b_cannot_touch_user_as_session(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    other = world.as_user(add_user(world.admin))
    llm_b = FakeLLM(other.conn)
    sid, qid = started.session_id, started.question.id

    try:
        assert (
            refused(lambda: submit_answer(other, llm_b, sid, qid, "x", now=world.clock))
            == "not_found"
        )
        assert (
            refused(lambda: continue_session(other, llm_b, sid, now=world.clock))
            == "not_found"
        )
        assert refused(lambda: report(other, sid, now=world.clock)) == "not_found"
        assert (
            refused(lambda: abandon_session(other, sid, now=world.clock)) == "not_found"
        )
        assert (
            refused(
                lambda: start_session(
                    other, llm_b, world.project, "backend", "junior", now=world.clock
                )
            )
            == "project_not_found"
        )
    finally:
        other.conn.close()
    assert session_row(world, sid)[0] == "active"


def test_project_must_be_ready(world: World) -> None:
    project = add_project(world.admin, world.user, status="embedding")
    llm = FakeLLM(world.db.conn)

    code = refused(
        lambda: start_session(
            world.db, llm, project, "backend", "junior", now=world.clock
        )
    )

    assert code == "project_not_ready"


def test_project_without_topics_for_the_role_is_refused(world: World) -> None:
    llm = FakeLLM(world.db.conn)

    code = refused(lambda: start(world, llm, role="frontend"))  # only backend matches

    assert code == "no_topics"


def test_failed_first_question_creates_no_session(world: World) -> None:
    llm = FakeLLM(world.db.conn, fail_questions=1)

    with pytest.raises(LLMBusyError):
        start(world, llm)

    count = world.admin.execute(
        "select count(*) from app.interview_sessions where owner_id = %s", (world.user,)
    ).fetchone()
    assert count == (0,)


def test_continue_session_recovers_after_a_failed_next_question(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    llm.fail_questions = 1

    with pytest.raises(LLMBusyError):
        submit_answer(
            world.db, llm, started.session_id, started.question.id, "x", now=world.clock
        )
    assert llm.judge_calls == 1  # the answer and its evaluation are saved

    step = continue_session(world.db, llm, started.session_id, now=world.clock)

    assert step.question is not None and step.question.position == 2
    assert llm.judge_calls == 1  # not judged again


def test_quota_is_counted_in_its_own_committed_transaction(world: World) -> None:
    world.admin.execute("delete from app.usage")
    consume = llm_quota(world.db)

    assert consume() == 1
    assert world.db.conn.info.transaction_status == TransactionStatus.IDLE
    row = world.admin.execute(
        "select calls from app.usage where scope = 'global'"
    ).fetchone()
    assert row == (1,)


def test_evaluation_rows_hold_scores_reasons_quotes_and_model(world: World) -> None:
    llm = FakeLLM(world.db.conn, lambda _: low(0, "trade_offs"))
    started = start(world, llm)
    submit_answer(
        world.db,
        llm,
        started.session_id,
        started.question.id,
        "my answer",
        now=world.clock,
    )

    row = world.admin.execute(
        "select e.scores, e.rationale, e.judge_model, e.flagged, e.owner_id"
        " from app.evaluations e join app.answers a on a.id = e.answer_id"
        " where a.question_id = %s",
        (started.question.id,),
    ).fetchone()
    assert row is not None
    scores, rationale, judge_model, flagged, owner = row
    assert scores == {
        "correctness": 3,
        "specificity": 3,
        "trade_offs": 0,
        "failure_modes": 3,
    }
    assert rationale["trade_offs"] == {"reason": "trade_offs reason 0", "quote": ""}
    assert rationale["correctness"]["quote"] == "my answer"
    assert "judge-" in judge_model and flagged is False and owner == world.user
    assert json.dumps(scores)  # plain JSON


def test_the_model_that_actually_answered_is_recorded_with_the_judge_version(
    world: World,
) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)
    llm.last_model = "gemini-3.5-flash"  # the fallback answered the judging call
    submit_answer(
        world.db,
        llm,
        started.session_id,
        started.question.id,
        "my answer",
        now=world.clock,
    )

    row = world.admin.execute(
        "select e.judge_model from app.evaluations e join app.answers a on a.id = e.answer_id"
        " where a.question_id = %s",
        (started.question.id,),
    ).fetchone()
    assert row is not None
    (judge_model,) = row

    assert judge_model.startswith("gemini-3.5-flash judge-")


def test_the_fake_llm_detects_an_open_transaction(world: World) -> None:
    llm = FakeLLM(world.db.conn)

    with (
        world.db.transaction(),
        pytest.raises(AssertionError, match="transaction is open"),
    ):
        llm.generate_json("s", "u", JudgeReply)
