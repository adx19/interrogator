"""Secret redaction for kept source files, run before any other stage reads them.

Regex only. Every pattern is in PATTERNS. A match is replaced by REDACTED plus the same
number of line breaks it covered, so line numbers stay the same for later stages.
"""

import re
from dataclasses import dataclass

REDACTED = "[REDACTED]"


@dataclass(frozen=True)
class SecretPattern:
    """A kind of secret. If the regex has a group named "secret", only it is replaced."""

    name: str
    regex: re.Pattern[str]


PATTERNS = [
    SecretPattern(
        "private key",
        re.compile(
            r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----",
            re.DOTALL,
        ),
    ),
    SecretPattern("aws access key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    SecretPattern(
        "github token",
        re.compile(
            r"\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})\b"
        ),
    ),
    SecretPattern(
        "slack token",
        re.compile(
            r"\bxox[abposr]-[A-Za-z0-9-]{10,}|https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+"
        ),
    ),
    SecretPattern(
        "stripe live key", re.compile(r"\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b")
    ),
    SecretPattern("google api key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}")),
    SecretPattern(
        "jwt", re.compile(r"\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
    ),
    # scheme://user:password@host: only the password is replaced.
    SecretPattern(
        "connection string password",
        re.compile(
            r"\b[A-Za-z][A-Za-z0-9+.-]*://[^\s:/@'\"`]+:(?P<secret>[^\s@/'\"`]+)@"
        ),
    ),
    # A quoted, non-empty value assigned to a name like password, secret, token or api_key.
    # Runs last, and skips values an earlier pattern already replaced.
    SecretPattern(
        "assigned secret",
        re.compile(
            r"(?i)\b[\w-]*(?:password|passwd|secret|token|api[_-]?key)[\w-]*['\"]?\s*[:=]\s*"
            r"(?P<quote>['\"`])(?P<secret>(?!\[REDACTED\](?P=quote))[^'\"`\n]+)(?P=quote)"
        ),
    ),
]


def _mask(value: str) -> str:
    return REDACTED + "\n" * value.count("\n")


def redact(text: str) -> tuple[str, int]:
    """Returns the text with every secret replaced, and how many were replaced."""
    count = 0

    def replace(match: re.Match[str]) -> str:
        nonlocal count
        count += 1
        if "secret" not in match.re.groupindex:
            return _mask(match.group(0))
        whole, offset = match.group(0), match.start()
        start, end = match.start("secret") - offset, match.end("secret") - offset
        return whole[:start] + _mask(whole[start:end]) + whole[end:]

    for pattern in PATTERNS:
        text = pattern.regex.sub(replace, text)
    return text, count
