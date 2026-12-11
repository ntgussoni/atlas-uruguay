"""Refresh report aggregates and all context snapshots using the active Python environment."""
import subprocess
import sys
from pathlib import Path
root=Path(__file__).resolve().parent
for script in ['ingest.py','ingest-context.py']:
    subprocess.run([sys.executable,str(root/script),*sys.argv[1:]],check=True)
