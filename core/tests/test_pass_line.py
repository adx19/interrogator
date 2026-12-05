import math

from hypothesis import given
from hypothesis import strategies as st

from core.interview import config
from core.interview.verdict import Gap, decide, pass_gaps, pass_line
from core.topics import TOPICS

TOPIC_IDS = sorted({t.id for role in TOPICS.values() for t in role})
percent = st.floats(min_value=0, max_value=100, allow_nan=False)
topic_scores = st.dictionaries(st.sampled_from(TOPIC_IDS), percent, max_size=7)
bugfix_scores = st.none() | percent


# ---- the sentence, by example ----------------------------------------------------------


def test_a_waitlist_session_is_told_what_to_raise() -> None:
    line = pass_line(68.4, {"caching": 45.2, "api_design": 84.0}, 75.0)

    assert line == (
        "To move to Pass: raise your overall score to 75% or higher (now 68%)"
        " and raise Caching to 55% or higher (now 45%)."
    )


def test_a_pass_has_nothing_to_raise() -> None:
    assert pass_line(80, {"caching": 70, "api_design": 90}, 70) is None
    assert pass_gaps(80, {"caching": 70, "api_design": 90}, 70) == []


def test_a_session_with_no_bug_fix_never_mentions_one() -> None:
    line = pass_line(60, {"caching": 50}, None)

    assert line is not None and "bug fix" not in line


def test_a_weak_bug_fix_is_named_last() -> None:
    line = pass_line(90, {"caching": 80}, 50.5)

    assert line == ("To move to Pass: raise the bug fix to 60% or higher (now 50%).")


def test_three_gaps_read_as_a_list() -> None:
    line = pass_line(40, {"caching": 30}, 20)

    assert line == (
        "To move to Pass: raise your overall score to 75% or higher (now 40%),"
        " raise Caching to 55% or higher (now 30%),"
        " and raise the bug fix to 60% or higher (now 20%)."
    )


def test_weakest_topics_come_first_and_all_of_them_are_listed() -> None:
    gaps = pass_gaps(80, {"caching": 50, "api_design": 20, "data_indexing": 54}, None)

    assert [g.label for g in gaps] == ["API design", "Caching", "Data and indexing"]


def test_a_score_just_under_a_line_is_not_shown_as_on_it() -> None:
    line = pass_line(74.99, {}, None)

    assert line is not None and "(now 74%)" in line


def test_no_topics_at_all_does_not_crash() -> None:
    assert pass_gaps(50, {}, None) == [Gap("overall", "your overall score", 50, 75)]


# ---- properties, against the verdict rules ----------------------------------------------


@given(percent, topic_scores, bugfix_scores)
def test_nothing_to_raise_exactly_when_the_verdict_is_pass(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> None:
    verdict, _ = decide(overall, topics, bugfix)

    assert (pass_gaps(overall, topics, bugfix) == []) == (verdict == "pass")
    assert (pass_line(overall, topics, bugfix) is None) == (verdict == "pass")


@given(percent, topic_scores, bugfix_scores)
def test_each_gap_is_a_real_shortfall_against_the_pass_thresholds(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> None:
    gaps = pass_gaps(overall, topics, bugfix)

    needs = {
        "overall": config.PASS_OVERALL,
        "topic": config.PASS_TOPIC,
        "bugfix": config.PASS_BUGFIX,
    }
    for gap in gaps:
        assert gap.need == needs[gap.kind]
        assert gap.have < gap.need
    assert any(g.kind == "overall" for g in gaps) == (overall < config.PASS_OVERALL)
    assert any(g.kind == "bugfix" for g in gaps) == (
        bugfix is not None and bugfix < config.PASS_BUGFIX
    )
    short = sum(1 for v in topics.values() if v < config.PASS_TOPIC)
    assert sum(1 for g in gaps if g.kind == "topic") == short


@given(percent, topic_scores, bugfix_scores)
def test_raising_every_gap_to_its_line_gives_a_pass(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> None:
    raised_topics = {t: max(v, config.PASS_TOPIC) for t, v in topics.items()}
    raised_bugfix = None if bugfix is None else max(bugfix, config.PASS_BUGFIX)

    verdict, _ = decide(max(overall, config.PASS_OVERALL), raised_topics, raised_bugfix)

    assert verdict == "pass"


@given(percent, topic_scores, bugfix_scores)
def test_the_sentence_names_every_gap_and_never_a_number_at_or_over_its_line(
    overall: float, topics: dict[str, float], bugfix: float | None
) -> None:
    gaps = pass_gaps(overall, topics, bugfix)
    line = pass_line(overall, topics, bugfix)
    if not gaps:
        assert line is None
        return

    assert (
        line is not None and line.startswith("To move to Pass: ") and line.endswith(".")
    )
    for gap in gaps:
        assert gap.label in line
        assert f"(now {math.floor(gap.have)}%)" in line
        assert math.floor(gap.have) < gap.need
    assert "None" not in line and "nan" not in line
