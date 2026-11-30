import uuid
from typing import Any

import pytest
import test_session
from test_session import (
    BACKEND,
    FakeLLM,
    Scores,
    World,
    answer_all,
    questions,
    refused,
    start,
)

from core.interview import config
from core.interview.session import report, submit_answer
from core.judge import DIMENSIONS

world = test_session.world  # the same fixture

SYMPTOM = "Some inputs that should be turned away get through."
BUGGY = "def ok(x, y):\n    if x > 0:\n        return True\n    return False"
ORIGINAL = "def ok(x, y):\n    if x > 0 and y:\n        return True\n    return False"


def add_task(w: World, level: str = "junior") -> uuid.UUID:
    row = w.admin.execute(
        "insert into app.bugfix_tasks (project_id, owner_id, level, file_path, symptom,"
        " buggy_code, original_code, expected_fix) values (%s, %s, %s, 'app/ok.py', %s,"
        " %s, %s, %s) returning id",
        (w.project, w.user, level, SYMPTOM, BUGGY, ORIGINAL, ORIGINAL),
    ).fetchone()
    assert row is not None
    return uuid.UUID(str(row[0]))


def to_bugfix(w: World, llm: FakeLLM) -> tuple[uuid.UUID, Any]:
    """Starts a session and answers every question before the bug fix."""
    started = start(w, llm)
    question = started.question
    while question.kind != "bugfix":
        step = submit_answer(
            w.db, llm, started.session_id, question.id, "x", now=w.clock
        )
        question = step.question
    return started.session_id, question


def all_(score: int) -> Scores:
    return {d: score for d in DIMENSIONS}


def test_bugfix_question_comes_last_with_its_symptom_and_no_llm(world: World) -> None:
    task = add_task(world)
    llm = FakeLLM(world.db.conn)

    session_id, question = to_bugfix(world, llm)

    assert question.text == f"{SYMPTOM} Fix the bug in the code below."
    assert (question.file_path, question.buggy_code, question.symptom) == (
        "app/ok.py",
        BUGGY,
        SYMPTOM,
    )
    assert len(llm.question_prompts) == len(BACKEND)  # none for the bug fix
    step = submit_answer(
        world.db, llm, session_id, question.id, ORIGINAL, now=world.clock
    )
    assert step.complete
    rows = questions(world, session_id)
    assert rows[-1][1:3] == ("bugfix", "bugfix") and len(rows) == len(BACKEND) + 1
    linked = world.admin.execute(
        "select bugfix_task_id from app.questions where session_id = %s and kind = 'bugfix'",
        (session_id,),
    ).fetchone()
    assert linked == (task,)
    assert "Submitted code:" in llm.last_judge_prompt
    assert BUGGY in llm.last_judge_prompt


def test_bugfix_keeps_the_session_at_eight_questions(world: World) -> None:
    add_task(world)
    llm = FakeLLM(world.db.conn, lambda _: {**all_(3), "correctness": 0})
    started = start(world, llm)

    answer_all(world, llm, started.session_id, started.question)

    kinds = [q[1] for q in questions(world, started.session_id)]
    assert len(kinds) == config.MAX_QUESTIONS and kinds[-1] == "bugfix"


def test_bugfix_answers_may_be_20000_characters(world: World) -> None:
    add_task(world)
    llm = FakeLLM(world.db.conn)
    session_id, question = to_bugfix(world, llm)

    too_long = "x" * (config.MAX_BUGFIX_CHARS + 1)
    assert (
        refused(
            lambda: submit_answer(
                world.db, llm, session_id, question.id, too_long, now=world.clock
            )
        )
        == "too_long"
    )
    code = ("    return x\n" * 2000)[: config.MAX_BUGFIX_CHARS]
    assert len(code) == 20000
    step = submit_answer(world.db, llm, session_id, question.id, code, now=world.clock)
    assert step.complete


@pytest.mark.parametrize(
    ("bugfix_scores", "verdict"),
    [(all_(1), "fail"), (all_(2), "waitlist"), ({**all_(3), "correctness": 1}, "pass")],
)
def test_verdict_and_report_use_the_bugfix_percent(
    world: World, bugfix_scores: Scores, verdict: str
) -> None:
    add_task(world)
    # Five topic answers at 4, then the bug fix (the sixth judge call).
    llm = FakeLLM(world.db.conn, lambda i: bugfix_scores if i == 5 else all_(4))
    session_id, question = to_bugfix(world, llm)
    submit_answer(
        world.db, llm, session_id, question.id, "def ok(): pass", now=world.clock
    )

    result = report(world.db, session_id, now=world.clock)

    assert result.overall == pytest.approx(100.0)  # the bug fix is not in overall
    assert result.bugfix == pytest.approx(sum(bugfix_scores.values()) / 16 * 100)
    assert set(result.topics) == set(BACKEND)
    assert result.verdict == verdict
    assert result.answers[-1].kind == "bugfix"
    assert ORIGINAL not in repr(result)


def test_no_bugfix_task_means_no_bugfix_question(world: World) -> None:
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)

    answer_all(world, llm, started.session_id, started.question)

    assert "bugfix" not in [q[1] for q in questions(world, started.session_id)]
    assert report(world.db, started.session_id, now=world.clock).bugfix is None


def test_a_task_for_another_level_is_not_attached(world: World) -> None:
    add_task(world, level="senior")
    llm = FakeLLM(world.db.conn)
    started = start(world, llm)  # junior

    answer_all(world, llm, started.session_id, started.question)

    assert "bugfix" not in [q[1] for q in questions(world, started.session_id)]
