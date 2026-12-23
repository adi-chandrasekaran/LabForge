# LabForge

LabForge is a local NMR notebook for projects, workflows, experiments, research files, and an optional AI assistant. Each installation saves its own data on that computer. It does not synchronize with other installations.

## Download and open

1. Open [Releases](https://github.com/adi-chandrasekaran/LabForge/releases) and download the archive for your computer: **LabForge-macOS-AppleSilicon.zip** for newer Macs with an M-series chip, **LabForge-macOS-Intel.zip** for Intel Macs, **LabForge-Windows.zip**, or **LabForge-Linux.zip**. Release downloads are created when a maintainer tags a version after this PR is merged.
2. Extract the archive and run `LabForge` (`LabForge.exe` on Windows). On macOS or Linux, if necessary, run `chmod +x LabForge` in Terminal first. Because builds are not signed, your operating system may ask you to explicitly allow the app.
3. LabForge opens a browser page on `127.0.0.1`. Leave the launcher running while you work. Each launch may use a different port, so use the new browser tab after reopening it; an old tab cannot save changes once its launcher has stopped. The first screen offers **Create new account** and **Log in**. Choose **Create new account** on a fresh installation.
4. When you return, choose **Log in** with the same email and password. The same account reopens its saved notebook. Each new account starts with an empty notebook, even on a computer that already has another account.

If you forget a local password, open Terminal (or Command Prompt on Windows) in the extracted download folder and run `./LabForge --reset-password` (`LabForge.exe --reset-password` on Windows). Enter the account email and a new password when prompted. The password is hidden as you type; the command backs up the local notebook and signs out old sessions. For a source checkout, run `.venv/bin/python -m backend.app.password_reset` from the repository instead.

The download includes the frontend and backend. Node.js and Python are needed only to build from source. Your notebook is stored outside the download in your user data directory: `~/Library/Application Support/LabForge` on macOS, `%APPDATA%\\LabForge` on Windows, and `${XDG_DATA_HOME:-~/.local/share}/LabForge` on Linux. Back up that directory regularly. Uninstalling the launcher does not erase it.

Your Gemini API key is optional. To use Gemini, create a private `.env` file inside the user data directory with `NMR_LAB_GEMINI_API_KEY=your-key`. Never put the key in a GitHub issue or commit. Without a provider key, the notebook still works but hosted assistant requests are unavailable.

## Existing local notebook

An existing source checkout keeps its database and uploads in its `data` directory. Your existing Adi account and ANC2 work remain there. To move them to the standalone launcher on the same computer, **close both copies** and run from this repository:

```bash
python3 scripts/import-existing-notebook.py data
```

The migration copies the database and uploads without deleting the source. It refuses to overwrite an existing standalone notebook. Log in with the email and password already attached to your saved account. If an older notebook has no account password yet, its first local setup must be completed on that computer before other people use the installation.

## Build from source

Install Node.js 20+ and Python 3.11+, then run:

```bash
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
npm ci
make start
```

Open `http://127.0.0.1:5173`. See [local development](docs/operations/local-development.md) for tests and troubleshooting. To build a standalone executable for your current operating system, run `npm run build`, install PyInstaller into the virtual environment, and run `.venv/bin/python scripts/build-release.py`.

LabForge is available under the [MIT License](LICENSE).
