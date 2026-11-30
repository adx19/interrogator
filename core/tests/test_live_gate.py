import pytest
from conftest import live_tests_enabled


@pytest.mark.parametrize(
    ("run_live", "key", "enabled"),
    [
        (None, "a-key", False),  # a key in .env alone is not enough
        ("0", "a-key", False),
        ("1", None, False),
        ("1", "", False),
        ("1", "a-key", True),
    ],
)
def test_live_tests_need_run_live_tests_and_the_key(
    monkeypatch: pytest.MonkeyPatch,
    run_live: str | None,
    key: str | None,
    enabled: bool,
) -> None:
    for name, value in (("RUN_LIVE_TESTS", run_live), ("GEMINI_API_KEY", key)):
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)

    assert live_tests_enabled() is enabled
