import subprocess
import sys


def test_main_exits_zero() -> None:
    result = subprocess.run([sys.executable, "-m", "worker.main"], check=False)

    assert result.returncode == 0
