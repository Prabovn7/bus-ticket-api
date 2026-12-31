"""The worker runs in its own process, so it must load every model it needs by itself."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# A fresh interpreter: in this one, conftest has already imported every model.
CHECK = "import app.worker; from app.core.db import Base; Base.metadata.sorted_tables"


def test_the_worker_alone_can_resolve_every_foreign_key():
    result = subprocess.run(
        [sys.executable, "-c", CHECK], cwd=ROOT, capture_output=True, text=True, check=False
    )

    assert result.returncode == 0, result.stderr
