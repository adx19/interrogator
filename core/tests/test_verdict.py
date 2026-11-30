import pytest

from core.interview import config
from core.interview.verdict import decide, weighted_percent

ALL_TWO = {"correctness": 2, "specificity": 2, "trade_offs": 2, "failure_modes": 2}


def answer(**scores: int) -> dict[str, int]:
    return {**ALL_TWO, **scores}


def test_config_holds_the_weights_and_thresholds() -> None:
    assert config.MAIN_DIMENSIONS == {
        "backend": ("failure_modes", "trade_offs"),
        "frontend": ("specificity", "correctness"),
        "fullstack": ("specificity",),
        "devops": ("failure_modes",),
    }
    assert (config.FAIL_OVERALL, config.FAIL_TOPIC, config.FAIL_BUGFIX) == (55, 35, 40)
    assert (config.PASS_OVERALL, config.PASS_TOPIC, config.PASS_BUGFIX) == (75, 55, 60)


@pytest.mark.parametrize(
    ("role", "expected"),
    [
        # 4 on the main dimensions (weight 2), 0 on the rest (weight 1).
        ("backend", 2 * 4 * 2 / (6 * 4) * 100),  # failure_modes, trade_offs main
        ("frontend", 8 / (6 * 4) * 100),  # specificity, correctness main: both 0 here
        ("fullstack", 8 / (5 * 4) * 100),  # specificity main
        ("devops", 2 * 4 / (5 * 4) * 100 + 4 / (5 * 4) * 100),  # failure_modes main
    ],
)
def test_each_roles_main_dimensions_count_double(role: str, expected: float) -> None:
    scores = answer(correctness=0, specificity=0, trade_offs=4, failure_modes=4)
    assert weighted_percent(role, [scores]) == pytest.approx(expected)


def test_weighted_percent_averages_answers() -> None:
    assert weighted_percent("fullstack", [answer(), answer()]) == pytest.approx(50.0)
    assert weighted_percent("fullstack", [answer(specificity=4)]) == pytest.approx(
        (2 * 4 + 2 + 2 + 2) / (5 * 4) * 100
    )


def test_fail_when_overall_is_below_55() -> None:
    verdict, reason = decide(
        54.9, {"caching": 50.0, "api_design": 60.0, "data_indexing": 40.0}, None
    )
    assert verdict == "fail"
    assert reason.startswith("Fail: overall score 54% is below 55%.")  # rounded down
    assert "Data and indexing (40%)" in reason and "Caching (50%)" in reason
    assert "API design" not in reason


def test_fail_when_any_topic_is_below_35() -> None:
    verdict, reason = decide(80.0, {"caching": 34.0, "api_design": 90.0}, None)
    assert verdict == "fail"
    assert "Caching scored 34%, below the 35% minimum" in reason
    assert "API design" not in reason


def test_fail_when_the_bug_fix_is_below_40() -> None:
    verdict, reason = decide(80.0, {"caching": 80.0}, 39.0)
    assert verdict == "fail"
    assert "bug fix scored 39%, below the 40% minimum" in reason


def test_pass_needs_75_overall_every_topic_55_and_bug_fix_60() -> None:
    topics = {"caching": 56.0, "api_design": 90.0, "data_indexing": 70.0}
    verdict, reason = decide(75.0, topics, 60.0)
    assert verdict == "pass"
    assert reason.startswith("Pass:")
    assert "Caching (56%)" in reason and "Data and indexing (70%)" in reason
    assert "API design" not in reason


def test_bug_fix_rules_are_ignored_without_a_bug_fix_question() -> None:
    assert decide(75.0, {"caching": 60.0}, None)[0] == "pass"
    assert "bug fix" not in decide(75.0, {"caching": 60.0}, None)[1]


@pytest.mark.parametrize(
    ("overall", "topics", "bugfix", "says"),
    [
        (74.9, {"caching": 80.0}, None, "between 55% and 75%"),
        (
            80.0,
            {"caching": 54.0, "api_design": 90.0},
            None,
            "Caching scored 54%, below the 55% needed",
        ),
        (80.0, {"caching": 80.0}, 59.0, "bug fix scored 59%, below the 60% needed"),
    ],
)
def test_otherwise_waitlist(
    overall: float, topics: dict[str, float], bugfix: float | None, says: str
) -> None:
    verdict, reason = decide(overall, topics, bugfix)
    assert verdict == "waitlist"
    assert says in reason


def test_reason_names_at_most_two_topics() -> None:
    topics = {
        "caching": 40.0,
        "api_design": 41.0,
        "data_indexing": 42.0,
        "failure_handling": 90.0,
    }
    _, reason = decide(50.0, topics, None)
    named = [
        label
        for label in ("Caching", "API design", "Data and indexing", "Failure handling")
        if label in reason
    ]
    assert named == ["Caching", "API design"]
