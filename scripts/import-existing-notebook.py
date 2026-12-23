"""Copy an existing source checkout's notebook into the standalone app directory."""
from pathlib import Path
import argparse
import shutil
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.desktop import user_data_dir

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path, help="Existing LabForge data directory")
parser.add_argument("--destination", type=Path, default=user_data_dir(), help="Override the standalone data directory")
args = parser.parse_args()
source = args.source.expanduser().resolve()
database = source / "nmr_lab.sqlite3"
destination = args.destination.expanduser().resolve()
target = destination / "nmr_lab.sqlite3"
if not database.is_file():
    parser.error(f"No notebook found at {database}")
if target.exists():
    parser.error(f"Destination already exists at {target}; no data was overwritten")
destination.mkdir(parents=True, exist_ok=True)
with sqlite3.connect(database) as old, sqlite3.connect(target) as new:
    old.backup(new)
if (source / "uploads").is_dir():
    shutil.copytree(source / "uploads", destination / "uploads", dirs_exist_ok=True)
with sqlite3.connect(target) as new:
    for table in ("attachments", "research_assets"):
        columns = {row[1] for row in new.execute(f"PRAGMA table_info({table})")}
        if "local_path" not in columns:
            continue
        for record_id, old_path in new.execute(f"SELECT id, local_path FROM {table} WHERE local_path IS NOT NULL"):
            try:
                relative = Path(old_path).resolve().relative_to((source / "uploads").resolve())
            except ValueError:
                continue
            new.execute(f"UPDATE {table} SET local_path = ? WHERE id = ?", (str(destination / "uploads" / relative), record_id))
    new.commit()
print(f"Notebook copied to {destination}. Sign in with the existing account and password.")
