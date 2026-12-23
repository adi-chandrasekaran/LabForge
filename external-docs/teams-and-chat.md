# Teams And Chat

Use **Teams & Chats** for discussion between accounts on the same LabForge server. Channels and messages are saved to that server's database. Another installation on another computer has a separate database until the lab deploys a shared server.

## Set up accounts

When running with local accounts, the first person creates the lab owner account on the server computer. The lab owner can then open **Teams & Chats** and choose **Add** under Lab Members. Create a separate account for each person and share the initial password privately. Members sign in with their own email and password. Existing member records marked **no login yet** can receive an account by entering their existing email address. Members can change their password on **Profile**.

The local launcher enables these accounts by default. The localhost launcher only accepts connections from the computer where it runs.

## What You Can Do

- create a channel on the current LabForge server
- post a message
- reference a workflow
- reference an experiment
- attach an image such as a gel or chromatography screenshot

## Suggested Use

- `general` for broad lab updates
- `anc2-purification` for ANC2-specific troubleshooting
- new channels for SEC review, NMR prep, or a specific active experiment

## Persistence

Messages are stored in the local SQLite database. If you refresh the page, the channel list and message history should still be there.
The page checks for new messages every five seconds. Channel creators and the lab owner can change or delete their channels. Message authors and the lab owner can edit or delete messages.

## Current Limits

- Accounts communicate only when connected to the same server and database.
- Updates arrive by polling every five seconds.
- Image attachments only.
- Back up the server database and uploads before relying on chat for lab records.
