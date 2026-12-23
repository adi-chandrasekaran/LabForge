# Getting Started

LabForge is a local notebook for projects, workflows, experiments, NMR records, team discussion, and an AI research assistant.

## Start the app

From the repository folder, run `make start` in Terminal. Open `http://127.0.0.1:5173`. Leave the Terminal window open while using the app. Run `make stop` from another Terminal window when finished.

On the first run with local accounts, create the lab owner account. Existing ANC2 records stay in the same local database. The owner can add more accounts in **Teams & Chats**. Each account signs in on this same server. Separate laptop installations do not automatically share records or messages.

## Find your work

- **Projects** and **Workflow** show project structure and batch steps.
- **Assistant** answers questions about saved records and can prepare changes for review.
- **Change Review** shows proposed changes before they are applied.
- **NMR Data** shows proteins, samples, spectra, peaks, and shift comparisons once records are added.
- **Teams & Chats** holds discussions tied to workflows and experiments.
- **Docs** contains these guides.

## Saving and backups

Changes are saved in the local SQLite database. The sidebar's **Saved locally** status does not mean a hosted copy exists. Back up both `data/nmr_lab.sqlite3` and `data/uploads`. The Sync button does not yet transfer records to a hosted service.
