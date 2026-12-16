# LabForge Assistant

LabForge uses Gemini to retrieve notebook records, analyze research files, search public sources when enabled, and prepare changes that a lab member can review and apply. The model can inspect operation schemas and use the result of an earlier operation in a later one. For example, it can create a project, give a lab member editor access, create a workflow under the project, and add its steps from one prompt.

## Start locally

Follow [Local development](local-development.md). On an existing checkout, rerun the pinned Python and Node dependency installs. Put `NMR_LAB_GEMINI_API_KEY` in the untracked `.env` at the repository root, then restart with `make start`. The default model is `gemini-3.8-flash`. Override it with `NMR_LAB_GEMINI_MODEL`. Open **Assistant**, test the provider connection, and allow hosted AI processing for that user.

If the default model repeatedly times out, try `NMR_LAB_GEMINI_MODEL=gemini-3.5-flash-lite` in `.env`, restart LabForge, and run the connection test again.

Gemini is the multimodal, web, and change-planning path. The existing Ollama and OpenAI settings still serve the original text assistant. Hosted authentication and remote storage are deployment prerequisites outside the current local SQLite setup.

## Changes and evidence

- Projects support creation, edits, archiving through status, membership, transfer, and deletion. Experimental and standardized workflows support creation, editing, step and branch changes, reorder, insertion, publishing, and transfer.
- Experiments support creation, workflow instantiation, metadata, step status, and notes. NMR operations register or update samples, proteins, ligands, residues, spectra, peaks, assignments, and chemical shifts through the usual scientific validation.
- Professors can create, edit, deactivate, and reactivate lab members. The authenticated actor and active professor checks run again upon confirmation.
- The review screen shows the validated before and after values, source notes, and applied records. Review is valid for 24 hours. A notebook data edit after preview requires a fresh proposal. Confirmation is atomic and repeat confirmations return the first decision.
- The research library saves originals locally with checksums and processes PDFs page by page. Attach up to four files with a combined size of 25 MB per message. Scanned pages and images can be analyzed visually. The assistant can search relevant excerpts from your personal library when requested.
- Web search is off until enabled in the composer. When it is enabled, Gemini can use the current message in a separate grounded search request. Notebook records, attached files, and conversation history are kept out of that search request. Web usage depends on the provider plan.
- The run audit records which files were attached, tool calls, provider failures, and source citations. A proposal can cite source values or flag assumptions and missing input for the reviewer.

## Manual acceptance

Use a disposable notebook with `NMR_LAB_DATA_DIR="$(mktemp -d)" make start`.

1. Open **Assistant** and verify the composer is gated by hosted consent. Test the provider connection, allow consent, and ask it to list stored NMR spectra. Expand the evidence audit and check the source record IDs.
2. Send “Create a project named Maintenance Review, code MAINT-DEMO. Give Okafor editor access. Add an instrument log workflow with steps Review log and Record follow-up.” Confirm the project is absent in **Projects** while the proposal is pending. Review the change set, confirm, and follow the applied record links. Reload and verify there is one project and the workflow has both steps.
3. Prepare an update to that project, edit the project directly from another tab, and try to confirm the original proposal. Verify it becomes stale. Prepare another update, reject it, and verify the project stays as you left it.
4. Upload a text PDF, a scanned PDF, and a non-sensitive instrument screenshot in **Research library**. Attach each in turn, ask an observation question, and open its page or image citation. Reload the chat and confirm citations persist. Try a PDF renamed as PNG and an encrypted PDF to check error handling.
5. Ask for a current public reference with web search on. Watch the live search stage, open the public citation, and check the audit for search queries. Repeat with web search off and confirm there is no web tool call.
6. Use the history panel to find, rename, archive, and restore a conversation. Stop a long request and retry the draft from the composer.
7. As a professor, prepare a proposal to create and deactivate a disposable lab member. Try to deactivate the signed-in professor and verify the assistant reports the permission check.

## Automated checks

```bash
npm run backend:test
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser suite runs the real frontend, API, and database with a scripted provider and isolated SQLite data. Automated tests use no Gemini quota.
