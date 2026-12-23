"""Build a standalone OS-specific LabForge executable after `npm run build`."""
from pathlib import Path
import os
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
frontend = root / "dist"
if not (frontend / "index.html").is_file():
    raise SystemExit("Run `npm ci` and `npm run build` first")
(root / ".local-run").mkdir(exist_ok=True)

subprocess.run([
    sys.executable, "-m", "PyInstaller", "--clean", "--noconfirm", "--onefile",
    "--name", "LabForge", "--paths", str(root),
    "--specpath", str(root / ".local-run"),
    "--workpath", str(root / ".local-run" / "pyinstaller-build"),
    "--distpath", str(root / "dist"),
    "--add-data", f"{frontend}{os.pathsep}frontend",
    "--collect-all", "google.genai", "--collect-all", "pypdf",
    "--collect-submodules", "sqlalchemy", "--collect-submodules", "uvicorn",
    str(root / "backend" / "app" / "desktop.py"),
], cwd=root, env={**os.environ, "PYINSTALLER_CONFIG_DIR": str(root / ".local-run" / "pyinstaller-cache")}, check=True)
