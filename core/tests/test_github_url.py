import pytest

from core.github import GitHubRepo, parse_github_url


@pytest.mark.parametrize(
    ("url", "owner", "repo"),
    [
        ("https://github.com/octo-org/hello-world", "octo-org", "hello-world"),
        ("https://github.com/octo-org/hello-world.git", "octo-org", "hello-world"),
        ("https://github.com/octo-org/hello-world/", "octo-org", "hello-world"),
        ("https://github.com/a/b", "a", "b"),
        ("https://github.com/User1/my.repo_name-2", "User1", "my.repo_name-2"),
        ("https://github.com/x/.github", "x", ".github"),
    ],
)
def test_valid_urls_are_accepted(url: str, owner: str, repo: str) -> None:
    assert parse_github_url(url) == GitHubRepo(owner, repo)


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/a/b",
        "https://gitlab.com/a/b",
        "https://www.github.com/a/b",
        "https://github.com.evil.com/a/b",
        "https://github.com@evil.com/a/b",
        "https://evil.com/github.com/a/b",
        "https://githubXcom/a/b",
        "https://github.com:443/a/b",
        "https://github.com/a",
        "https://github.com/a/b/tree/main",
        "https://github.com/a/b/c",
        "https://github.com/a/b?ref=x",
        "https://github.com/a/b#readme",
        "https://github.com/a/b.git/",
        "https://github.com/a b/c",
        "https://github.com/a/b c",
        " https://github.com/a/b",
        "https://github.com/a/b\n",
        "https://github.com/-a/b",
        "https://github.com/a-/b",
        "https://github.com/a--b/c",
        "https://github.com/" + "a" * 40 + "/b",
        "https://github.com/a/" + "b" * 101,
        "https://github.com/a/..",
        "https://github.com/a/.",
        "https://github.com/a/%2e%2e",
        "https://github.com/a/b//",
        "github.com/a/b",
        "",
    ],
)
def test_other_urls_are_rejected(url: str) -> None:
    assert parse_github_url(url) is None
