# Research Assistant

The Assistant can answer questions about records in your LabForge notebook and prepare changes for you to review.

## Ask about your lab work

Open **Assistant** and ask about a project, batch, workflow, or stored NMR data. The answer should describe what the notebook actually contains. If no spectra are stored, it says so rather than inventing a summary.

## Review proposed changes

For changes to notebook records, the Assistant prepares a change set. Read the proposed actions before confirming them. The **Change Review** tab lists pending changes. A confirmed change is saved to the local database.

## Conversations

Saved conversations can be reopened from the Assistant page. A failed question does not erase an earlier conversation or undo a confirmed change.

## Provider setup

The assistant uses the provider configured on the backend. The Gemini key belongs in the local `.env` file as `NMR_LAB_GEMINI_API_KEY`. Restart the backend after changing it. Never put this key in a chat message or browser setting.
