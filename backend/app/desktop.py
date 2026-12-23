"""Standalone, loopback-only LabForge launcher for release downloads."""
from __future__ import annotations

import os
from pathlib import Path
import socket
import sys
from threading import Timer
import webbrowser


def user_data_dir() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "LabForge"
    if os.name == "nt":
        return Path(os.environ.get("APPDATA", str(Path.home()))) / "LabForge"
    return Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / "LabForge"


def main() -> None:
    if os.name != "nt":
        os.umask(0o077)
    data_dir = Path(os.environ.get("NMR_LAB_DATA_DIR", str(user_data_dir()))).expanduser().resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    os.environ["NMR_LAB_DATA_DIR"] = str(data_dir)
    os.environ["NMR_LAB_DATABASE_URL"] = f"sqlite:///{data_dir / 'nmr_lab.sqlite3'}"
    os.environ["NMR_LAB_UPLOADS_DIR"] = str(data_dir / "uploads")
    os.environ["NMR_LAB_AUTH_BACKEND"] = "local"
    os.environ.pop("NMR_LAB_SEED_SHOWCASE", None)
    if "--reset-password" in sys.argv[1:]:
        from backend.app.password_reset import interactive_reset
        try:
            interactive_reset(data_dir / "nmr_lab.sqlite3")
        except (ValueError, OSError) as error:
            raise SystemExit(f"Password reset failed: {error}") from error
        return
    settings_file = data_dir / ".env"
    if settings_file.is_file():
        for line in settings_file.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.partition("=")
            key = key.strip()
            if separator and key in {"NMR_LAB_GEMINI_API_KEY", "NMR_LAB_GEMINI_MODEL", "NMR_LAB_AGENT_PROVIDER", "NMR_LAB_OLLAMA_BASE_URL", "NMR_LAB_OLLAMA_MODEL"}:
                os.environ[key] = value.strip().strip('"').strip("'")

    from fastapi import HTTPException
    from fastapi.responses import FileResponse
    import uvicorn
    from backend.app.main import app

    bundle_root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[2]))
    frontend = bundle_root / "frontend"
    if not (frontend / "index.html").is_file():
        raise RuntimeError("The LabForge frontend is missing from this download")

    # The packaged React app owns /docs; API docs remain available at /openapi.json.
    app.router.routes[:] = [route for route in app.router.routes if getattr(route, "path", None) != "/docs"]

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(404)
        target = (frontend / full_path).resolve()
        if frontend.resolve() not in target.parents and target != frontend.resolve():
            raise HTTPException(404)
        if target.is_file():
            return FileResponse(target)
        return FileResponse(frontend / "index.html")

    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    print(f"LabForge is opening at {url}. Leave this window open while using it.", flush=True)
    if os.getenv("NMR_LAB_NO_BROWSER") != "1":
        Timer(1.5, lambda: webbrowser.open(url)).start()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")


if __name__ == "__main__":
    main()
