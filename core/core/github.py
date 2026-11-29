"""GitHub repository URLs: the only form users may give, parsed into owner and repo.

Every URL the app fetches is built in code from the parsed parts, never taken from
the user's text.
"""

import re
from dataclasses import dataclass

# GitHub's rules: owner is letters, digits and single inner hyphens (at most 39);
# repo is letters, digits, ".", "_" and "-" (at most 100).
_URL = re.compile(
    r"https://github\.com/"
    r"(?P<owner>[A-Za-z0-9](?:-?[A-Za-z0-9])*)/"
    r"(?P<repo>[A-Za-z0-9._-]{1,100}?)"
    r"(?:\.git|/)?"
)


@dataclass(frozen=True)
class GitHubRepo:
    owner: str
    repo: str


def parse_github_url(url: str) -> GitHubRepo | None:
    """Returns the owner and repo of https://github.com/<owner>/<repo>, else None."""
    match = _URL.fullmatch(url)
    if match is None:
        return None
    owner, repo = match["owner"], match["repo"]
    # A name still ending in ".git" (as in "b.git/") is not a real GitHub repo name.
    if len(owner) > 39 or repo in (".", "..") or repo.endswith(".git"):
        return None
    return GitHubRepo(owner, repo)
