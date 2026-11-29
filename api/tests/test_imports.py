import subprocess
import sys


def test_api_never_loads_an_embedding_model() -> None:
    """The API runs on Render free (512 MB): retrieval reads precomputed matches only."""
    code = (
        "import sys, api.main, core.rag; "
        "print(sorted(m for m in ('fastembed', 'onnxruntime', 'tokenizers') if m in sys.modules))"
    )
    result = subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, check=True
    )

    assert result.stdout.strip() == "[]"
