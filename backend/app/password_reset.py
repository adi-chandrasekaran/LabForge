"""Offline recovery for a notebook whose owner has forgotten the local password."""
from __future__ import annotations

import argparse
from datetime import datetime
from getpass import getpass
from pathlib import Path
import sqlite3
from uuid import uuid4

from .passwords import hash_password


def reset_password(database_path: Path, email: str, new_password: str) -> Path:
    """Change one local password, revoke sessions, and back up the notebook first."""
    database_path = database_path.expanduser().resolve()
    if not database_path.is_file():
        raise ValueError(f"No LabForge notebook found at {database_path}")
    if len(new_password) < 12 or len(new_password) > 256 or not new_password.strip():
        raise ValueError("New password must be between 12 and 256 characters")
    email = email.strip().lower()
    if not email:
        raise ValueError("Enter the email address for the account")

    with sqlite3.connect(f"file:{database_path}?mode=rw", uri=True, timeout=5) as notebook:
        notebook.execute("PRAGMA busy_timeout = 5000")
        try:
            account = notebook.execute(
                "SELECT users.id FROM users JOIN local_credentials ON local_credentials.user_id = users.id "
                "WHERE lower(users.email) = ? AND users.is_active = 1", (email,)
            ).fetchone()
        except sqlite3.OperationalError as error:
            raise ValueError("This notebook does not contain local accounts") from error
        if account is None:
            raise ValueError("No active local account has that email address")

        timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        backup = database_path.with_name(f"{database_path.stem}.before-password-reset-{timestamp}-{uuid4().hex[:8]}.sqlite3")
        try:
            with sqlite3.connect(backup) as backup_db:
                notebook.backup(backup_db)
            backup.chmod(0o600)
            notebook.execute("BEGIN IMMEDIATE")
            notebook.execute("UPDATE local_credentials SET password_hash = ? WHERE user_id = ?",
                             (hash_password(new_password), account[0]))
            notebook.execute("DELETE FROM local_sessions WHERE user_id = ?", (account[0],))
            notebook.commit()
        except Exception:
            notebook.rollback()
            backup.unlink(missing_ok=True)
            raise
    return backup


def interactive_reset(database_path: Path) -> None:
    if not database_path.is_file():
        raise ValueError(f"No LabForge notebook found at {database_path}")
    print(f"Recover a local LabForge account in {database_path}")
    email = input("Account email: ").strip()
    password = getpass("New password (12 characters minimum): ")
    confirmation = getpass("Repeat new password: ")
    if password != confirmation:
        raise ValueError("Passwords did not match; nothing was changed")
    backup = reset_password(database_path, email, password)
    print(f"Password updated. Existing sessions were signed out. Backup: {backup}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parents[2] / "data",
                        help="Folder containing nmr_lab.sqlite3 (defaults to this source checkout's data folder)")
    args = parser.parse_args()
    try:
        interactive_reset(args.data_dir / "nmr_lab.sqlite3")
    except (ValueError, sqlite3.Error, OSError) as error:
        parser.exit(1, f"Password reset failed: {error}\n")


if __name__ == "__main__":
    main()
