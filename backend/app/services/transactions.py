"""Commit direct edits, or flush within an explicitly managed change set."""
from contextlib import contextmanager

from sqlalchemy.orm import Session


def save_changes(db: Session) -> None:
    if db.info.get("agent_change_set"):
        db.flush()
    else:
        db.commit()


@contextmanager
def change_set_transaction(db: Session):
    db.info["agent_change_set"] = True
    try:
        yield
    finally:
        db.info.pop("agent_change_set", None)
