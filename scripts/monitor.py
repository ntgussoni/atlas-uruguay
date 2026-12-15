"""Hold a single-writer lock across the entire private review, including drafts."""
import fcntl
import os
import sys
from pathlib import Path

os.umask(0o077)
directory = Path(".atlas-action")
directory.mkdir(exist_ok=True)
with (directory / "monitor.lock").open("a") as lock:
    # The kernel releases this lock even when the process crashes.
    fcntl.flock(lock, fcntl.LOCK_EX)
    os.set_inheritable(lock.fileno(), True)
    os.execvp("node", ["node", "scripts/monitor.mjs", *sys.argv[1:]])
