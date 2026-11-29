import pytest

from worker.redaction import PATTERNS, REDACTED, redact


def fake(*parts: str) -> str:
    """Builds a fake secret at run time, so no secret-shaped text sits in the repo."""
    return "".join(parts)


AWS_KEY = fake("AKIA", "Z" * 16)
GITHUB_CLASSIC = fake("gh", "p_", "a1B2" * 9)
GITHUB_OAUTH = fake("gh", "o_", "x9" * 18)
GITHUB_PAT = fake("github", "_pat_", "11AB" * 6, "_", "z" * 59)
SLACK_TOKEN = fake("xo", "xb-", "1234567890-", "abcdefABCDEF")
SLACK_HOOK = fake("https://hooks.", "slack.com/services/", "T0001/B0001/", "w" * 24)
STRIPE_KEY = fake("sk", "_live_", "q" * 24)
GOOGLE_KEY = fake("AI", "za", "S" * 35)
JWT = fake("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJ", "zdWIiOiIxIn0", ".", "sIg" * 10)
KEY_BODY = "MIIEowIBAAKCAQEAfake"
PRIVATE_KEY = fake(
    "-----BEGIN ",
    "RSA PRIVATE KEY-----\n",
    KEY_BODY,
    "\nline2\n-----END ",
    "RSA PRIVATE KEY-----",
)

CASES = [
    (f'AWS_ACCESS_KEY_ID = "{AWS_KEY}"', AWS_KEY),
    (f"login({GITHUB_CLASSIC!r})", GITHUB_CLASSIC),
    (f"headers = {{'Authorization': 'token {GITHUB_OAUTH}'}}", GITHUB_OAUTH),
    (f"const pat = `{GITHUB_PAT}`;", GITHUB_PAT),
    (f"client = Slack({SLACK_TOKEN!r})", SLACK_TOKEN),
    (f"fetch('{SLACK_HOOK}')", SLACK_HOOK),
    (f"stripe.api_key = {STRIPE_KEY!r}", STRIPE_KEY),
    (f"maps.init({{key: '{GOOGLE_KEY}'}})", GOOGLE_KEY),
    (f"const session = '{JWT}'", JWT),
    (f'KEY = """\n{PRIVATE_KEY}\n"""', KEY_BODY),
    ("url = 'postgres://app:s3cr3t-pass@db.example.com:5432/app'", "s3cr3t-pass"),
    ("mongo = 'mongodb+srv://admin:Mng0-pw@cluster.example.net'", "Mng0-pw"),
    ('password = "hunter2-value"', "hunter2-value"),
    ("DB_PASSWORD='pw-value'", "pw-value"),
    ("api_key: 'k-12345'", "k-12345"),
    ('{"client_secret": "abc-secret-value"}', "abc-secret-value"),
    ("const apiKey = 'ak-value';", "ak-value"),
    ('const authToken = "tkn-value";', "tkn-value"),
    ('APIKEY = "apikey-value"', "apikey-value"),
]


@pytest.mark.parametrize(("code", "secret"), CASES)
def test_secret_is_redacted(code: str, secret: str) -> None:
    redacted, count = redact(code)

    assert secret not in redacted
    assert REDACTED in redacted
    assert count >= 1


@pytest.mark.parametrize(("code", "secret"), CASES)
def test_line_count_is_unchanged(code: str, secret: str) -> None:
    source = f"first line\n{code}\nlast line\n"

    redacted, _ = redact(source)

    assert redacted.count("\n") == source.count("\n")
    assert redacted.startswith("first line\n") and redacted.endswith("last line\n")


def test_each_secret_is_counted_once() -> None:
    redacted, count = redact(f"a = '{STRIPE_KEY}'\ntoken = '{JWT}'\npassword = 'x'\n")

    assert count == 3
    assert (
        redacted == f"a = '{REDACTED}'\ntoken = '{REDACTED}'\npassword = '{REDACTED}'\n"
    )


@pytest.mark.parametrize(
    "code",
    [
        "token = None",
        "token: str = ''",
        'token = ""',
        "def refresh(token):\n    return token",
        "# password must be at least 8 characters",
        "api_key = os.environ['API_KEY']",
        "api_key = os.getenv('API_KEY')",
        'if password == "":',
        'if password != "":',
        "const secret = process.env.SECRET;",
        "DATABASE_URL = 'postgres://localhost:5432/app'",
        "url = 'https://user@example.com/path'",
        '<input type="password" name="password" />',
        "passwordInput.focus()",
        "export function verifyToken(token: string): boolean {",
    ],
)
def test_code_that_only_looks_similar_is_left_alone(code: str) -> None:
    assert redact(code) == (code, 0)


def test_patterns_live_in_one_list() -> None:
    names = {pattern.name for pattern in PATTERNS}

    assert {
        "private key",
        "aws access key",
        "github token",
        "slack token",
        "stripe live key",
        "google api key",
        "jwt",
        "connection string password",
        "assigned secret",
    } <= names
