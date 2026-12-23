# Troubleshooting

## Backend Does Not Start

Confirm Python dependencies are installed:

```bash
.venv/bin/python -m pip install -r requirements-dev.txt
```

Then run from the repository folder:

```bash
make stop
make start
```

## Frontend Does Not Start

Run the combined launcher:

```bash
make start
```

If the frontend loads but shows API errors:

- Make sure `make start` reports that LabForge is ready.
- Open `http://127.0.0.1:8000/api/v1/health` first.
- If Swagger loads, refresh the frontend.

## Database Issues

The local SQLite database lives at `data/nmr_lab.sqlite3`. Deleting that file resets local data. Do not delete it if you need to preserve experiments.

## Sync Status Looks Stuck

- `SAVED LOCALLY` is expected after edits because hosted sync is still a placeholder.
- Pressing `SYNC` currently records an attempted sync and confirms that the notebook is still operating in local-only mode.
- This is not data loss. Your changes remain in SQLite unless you manually delete the local database.

## Teams Page Does Not Load

- Confirm the backend is running and `http://127.0.0.1:8000/api/v1/health` responds.
- If you see a sign-in screen, use your own account. The lab owner can add accounts under **Teams & Chats**.
- If you cannot see another member's message, confirm you are both connected to the same LabForge server. Separate installations do not sync.
- Refresh the frontend after the backend is confirmed healthy.
- If message posting fails, check that the selected image is one of the allowed types: PNG, JPEG, WEBP, GIF, or SVG.
