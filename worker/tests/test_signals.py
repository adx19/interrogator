import os
import signal
import subprocess
import sys
import time

import pytest

pytestmark = pytest.mark.skipif(
    sys.platform == "win32", reason="SIGTERM is a hard kill on Windows; runs in CI"
)


@pytest.mark.parametrize("signum", [signal.SIGINT, signal.SIGTERM])
def test_worker_exits_cleanly_on_signal(database_url: str, signum: int) -> None:
    worker = subprocess.Popen(
        [sys.executable, "-m", "worker"],
        env={**os.environ, "DATABASE_URL": database_url},
    )
    time.sleep(1)

    worker.send_signal(signum)

    assert worker.wait(timeout=10) == 0
