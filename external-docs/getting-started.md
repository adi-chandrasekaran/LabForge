# Getting Started

LabForge is an individual local notebook for projects, workflows, experiments, NMR records, and an AI research assistant.

## Start the app

From the repository folder, run `make start` in Terminal. Open `http://127.0.0.1:5173`. Leave the Terminal window open while using the app. Run `make stop` from another Terminal window when finished.

On the first run, create your local account. Existing ANC2 records stay in the same local database. Each installation stores its own records; copies on different computers do not share data.

## Find your work

- **Projects** and **Workflow** show project structure and batch steps.
- **Assistant** answers questions about saved records and can prepare changes for review.
- **Change Review** shows proposed changes before they are applied.
- **NMR Data** shows proteins, samples, spectra, peaks, and shift comparisons once records are added.
- **Docs** contains these guides.

## Saving and backups

Changes are saved in the local SQLite database. The sidebar's **Saved locally** status does not mean a hosted copy exists. Back up both `data/nmr_lab.sqlite3` and `data/uploads`. The Sync button does not yet transfer records to a hosted service.
