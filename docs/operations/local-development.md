# Local Development

From the repository root, install Node.js 20+ and Python 3.11+, then run:

```bash
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
npm ci
make start
```

Open [LabForge](http://127.0.0.1:5173) and [API docs](http://127.0.0.1:8000/docs). The frontend proxies API calls to the backend. Use Ctrl+C or run `make stop` from another terminal. The backend and frontend logs are in `.local-run/`.

If either default port is occupied, choose free ports:

```bash
BACKEND_PORT=8010 FRONTEND_PORT=5180 make start
```

For a real assistant connection, put `NMR_LAB_GEMINI_API_KEY` in an untracked `.env` file at the repository root and restart. `NMR_LAB_GEMINI_MODEL` overrides the default model. The notebook can be used without a provider key.

For a clean manual run, set `NMR_LAB_DATA_DIR="$PWD/.local-run/manual"` before starting. Open Home, Projects, Workflow, NMR Data, and Assistant. Confirm the browser's Network panel shows successful `/api/v1` requests and that Assistant reports its configuration when a key is absent.

Run the automated checks:

```bash
npm run backend:test
npm run build
npx playwright install chromium
NMR_LAB_DATA_DIR="$(mktemp -d)" npm run test:e2e
```
