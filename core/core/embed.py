"""Text embeddings with BAAI/bge-small-en-v1.5 (384 dimensions) through fastembed.

The model is downloaded once into the repo's gitignored .cache folder; Hugging Face's
own files go there too, so nothing is written outside the project. Its telemetry is off.

Passages are embedded as they are. Queries get the model card's instruction in front
(QUERY_INSTRUCTION) through embed_queries; fastembed's query_embed does not add it.
"""

import os
from functools import lru_cache
from pathlib import Path
from typing import Protocol

MODEL_NAME = "BAAI/bge-small-en-v1.5"
DIMENSIONS = 384
BATCH_SIZE = 64
QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: "
CACHE = Path(__file__).resolve().parents[2] / ".cache"


class Embedder(Protocol):
    def embed_passages(self, texts: list[str]) -> list[list[float]]: ...

    def embed_queries(self, texts: list[str]) -> list[list[float]]: ...


class FastEmbedder:
    def __init__(self) -> None:
        # Set before fastembed imports huggingface_hub, which reads them once.
        os.environ.setdefault("HF_HOME", str(CACHE / "huggingface"))
        os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        from fastembed import TextEmbedding

        self._model = TextEmbedding(MODEL_NAME, cache_dir=str(CACHE / "models"))

    def embed_queries(self, texts: list[str]) -> list[list[float]]:
        """Search queries, with the model card's instruction in front."""
        return self.embed_passages([QUERY_INSTRUCTION + text for text in texts])

    def embed_passages(self, texts: list[str]) -> list[list[float]]:
        return [
            [float(x) for x in vector]
            for vector in self._model.embed(texts, batch_size=BATCH_SIZE)
        ]


@lru_cache(maxsize=1)
def get_embedder() -> Embedder:
    """The process's one model, loaded on first use (a few seconds)."""
    return FastEmbedder()
