import math

from core.embed import DIMENSIONS, get_embedder


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    return dot / (math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b)))


def test_real_model_embeds_passages_with_meaning() -> None:
    """Runs the real model (downloads it into the repo's .cache the first time)."""
    question, code, weather = get_embedder().embed_passages(
        [
            "How is the user's password checked?",
            "def verify_password(user, password):\n    return hash(password) == user.hash",
            "The weather is sunny today.",
        ]
    )

    assert len(question) == len(code) == len(weather) == DIMENSIONS
    assert cosine(question, code) > cosine(question, weather)
