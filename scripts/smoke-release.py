"""Check that a built download serves a fresh local notebook on loopback."""
from pathlib import Path
import json
import os
import re
import subprocess
import tempfile
import time
from urllib.request import urlopen


root = Path(__file__).resolve().parents[1]
executable = root / "dist" / os.environ.get("LABFORGE_EXECUTABLE", "LabForge")
with tempfile.TemporaryDirectory(prefix="labforge-smoke-") as temporary:
    data_dir = Path(temporary) / "notebook"
    log_path = Path(temporary) / "launcher.log"
    environment = {**os.environ, "NMR_LAB_DATA_DIR": str(data_dir), "NMR_LAB_NO_BROWSER": "1"}
    with log_path.open("w+") as output:
        process = subprocess.Popen([str(executable)], cwd=root, env=environment,
                                   stdout=output, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                output.flush()
                log = log_path.read_text(encoding="utf-8", errors="replace")
                address = re.search(r"http://127\.0\.0\.1:\d+", log)
                if address:
                    base = address.group()
                    try:
                        with urlopen(base + "/api/v1/health", timeout=2) as response:
                            assert response.status == 200
                        with urlopen(base + "/api/v1/auth/status", timeout=2) as response:
                            status = json.load(response)
                        assert status == {"backend": "local", "setup_required": True}, status
                        for path in ("/", "/docs"):
                            with urlopen(base + path, timeout=2) as response:
                                assert response.status == 200
                        print(f"Standalone smoke test passed at {base}")
                        break
                    except (OSError, TimeoutError):
                        pass
                if process.poll() is not None:
                    raise RuntimeError(f"LabForge exited early: {log}")
                time.sleep(0.25)
            else:
                raise TimeoutError(f"LabForge did not start: {log_path.read_text(errors='replace')}")
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
