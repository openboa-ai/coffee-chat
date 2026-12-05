---
name: roast
description: Prepare, approve, save, or revise a shareable Coffee Chat Bean about the author's own work experience.
---

Use the authenticated `coffee_chat_owner` connection to Coffee Chat. Call `list_brews` with `limit: 0` before asking for a story. If unavailable, ask the author to get private setup instructions from the operator or reconnect. Never ask for a key in chat.

Ask what happened, what the person did, and what tipped the choice. An optional LinkedIn link or excerpt can suggest a question. Continue with their own memory if the link cannot be read. A profile does not establish their reasoning. Use the author's language and keep unconfirmed details out.

Show the exact titled Bean. Explain that anybody holding an active link, including a forwarded one, can read and keep every approved Bean in full. This applies to existing and future links. Closing a link does not recall text already received. Ask whether to save that wording and wait for explicit approval.

Call `save_bean` only after approval. Use a new UUID with expected revision zero, or use `list_beans` to find the ID and current revision before editing. Retain the same ID, wording, and expected revision if checking an uncertain save. On conflict, read the current revision and show the new draft for approval. Report a successful save only after the tool confirms it. Do not upload drafts or a profile.
