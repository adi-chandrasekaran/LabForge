from pathlib import Path
from fastapi.testclient import TestClient
from backend.app import database
from backend.app.config import get_settings
from backend.app.main import app
from backend.app.password_reset import reset_password

WRITE = {"X-LabForge-Request": "1"}

def test_new_accounts_have_separate_persistent_notebooks(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NMR_LAB_AUTH_BACKEND", "local")
    monkeypatch.delenv("NMR_LAB_SEED_SHOWCASE", raising=False)
    monkeypatch.setenv("NMR_LAB_DATA_DIR", str(tmp_path))
    get_settings.cache_clear()
    database.configure_database(f"sqlite:///{tmp_path / 'nmr_lab.sqlite3'}")
    database.init_db()
    try:
        with TestClient(app) as first:
            assert first.get("/api/v1/auth/status").json()["setup_required"] is True
            owner = first.post("/api/v1/auth/bootstrap", headers=WRITE, json={"email": "one@example.test", "display_name": "One", "password": "strong-first-password"})
            assert owner.status_code == 200, owner.text
            assert first.get("/api/v1/projects").json() == []
            made = first.post("/api/v1/projects", headers=WRITE, json={"title": "Private", "code": "PRIVATE"})
            assert made.status_code == 201, made.text
            backup = reset_password(tmp_path / "nmr_lab.sqlite3", "one@example.test", "replacement-password-123")
            assert backup.is_file()
            assert first.get("/api/v1/projects").status_code == 401
            assert first.post("/api/v1/auth/login", headers=WRITE,
                              json={"email": "one@example.test", "password": "strong-first-password"}).status_code == 401
            assert first.post("/api/v1/auth/login", headers=WRITE,
                              json={"email": "one@example.test", "password": "replacement-password-123"}).status_code == 200
            assert len(first.get("/api/v1/projects").json()) == 1
            with TestClient(app) as second:
                created = second.post("/api/v1/auth/register", headers=WRITE, json={"email": "two@example.test", "display_name": "Two", "password": "strong-second-password"})
                assert created.status_code == 201, created.text
                assert second.get("/api/v1/projects").json() == []
                assert second.get(f"/api/v1/projects/{made.json()['id']}").status_code == 404
                second.post("/api/v1/auth/logout", headers=WRITE)
                logged_in = second.post("/api/v1/auth/login", headers=WRITE, json={"email": "two@example.test", "password": "strong-second-password"})
                assert logged_in.status_code == 200
                assert second.get("/api/v1/projects").json() == []
            assert len(first.get("/api/v1/projects").json()) == 1
    finally:
        database.engine.dispose()
        get_settings.cache_clear()
        database.configure_database()
