# Coffee Chat system design

**Design only.** The [product intent](../intent.md) is agreed. The design covers one complete exchange between an author and a guest. An author approves an experience, a guest asks their own question in a separate Codex session, and the answer gives them something worth asking next.

The [implementation design](implementation-design.md) specifies the plugin package, Worker operations, D1 tables, credentials and build order.

## Where the experience lives

**Both people install the same Coffee Chat plugin in their own Codex.** The author can close Codex after sharing. The guest asks Brew about the author. Every active link from that author draws on the same current, shareable knowledge base of approved Beans. The guest’s question determines which experiences Brew uses in its answer.

```text
Vercel landing        Learn what Coffee Chat does and copy the install prompt into Codex
Vercel invitation     Continue with this Brew in the guest's Codex
Vercel My Page        Owner-only read of saved Beans and created links via the Worker

Author's Codex + plugin  -- save Bean / create Brew -->  Cloudflare Worker  -- read/write --> D1
Guest's Codex + plugin   -- read Brew --------------->  same MCP server
                        <-- current approved Beans ---
```

| Component | Job in this release |
| --- | --- |
| Vercel web client | Explain the product with one short exchange and offer **Copy install prompt**. A guest invitation offers a single button to copy its prompt into Codex. Private **My Page** shows the owner their approved experiences and the links they created, with current states and optional labels. There is no LinkedIn input, chat box, or editor on the website. [Vercel static hosting](https://vercel.com/docs/builds/configure-a-build#skip-build-step) |
| Codex plugin | A single install delivers two skills, **Roast** and **Brew**, and the connection to the fixed Cloudflare MCP endpoint. Codex supplies the model. Installation happens before either skill runs. |
| Cloudflare Worker | Expose the MCP tools below over HTTPS. Resolve an active link to its owner and read only that owner’s current approved Beans. [Cloudflare MCP server](https://developers.cloudflare.com/agents/model-context-protocol/apis/handler-api/) |
| Cloudflare D1 | Persist each author's approved Beans and each Brew's owner and state. An invitation contains no story list or copy of the knowledge base. Only the Worker uses the [D1 binding](https://developers.cloudflare.com/d1/worker-api/d1-database/). Guest questions and answers need no application database records. |

## First visit and installation

The main button copies a short instruction in the visitor's chosen language (English or Korean). The visitor pastes it into their own Codex. Codex uses its plugin installer, reuses an existing installation when possible, and reports which checks passed. If the host requires a user action, it explains that specific step. After installation, a guest continues with their invitation. A prospective author can start Roast to check their author connection.

**Proposed copy for the published plugin**

> Install Coffee Chat from the official OpenBoa project at https://github.com/openboa-ai/coffee-chat in this Codex environment. If it is already installed, check it. Confirm that Roast and Brew are available and that the configured Coffee Chat MCP server responds. Tell me if anything still needs my attention.

The release must supply a working install source before this prompt is offered as usable. The public prompt contains no personal LinkedIn URL, invitation token, or credentials. A guest uses the invitation page’s single button and pastes the prompt into Codex. If the plugin is present, Brew opens the invitation. If it is missing, Codex offers to install it and waits for approval. When a fresh chat is needed, the guest can paste the same prompt again. Setup alone does not load a profile, save a Bean, or create an invitation.

**First-time author.** Writing requires a privately provisioned owner connection. As part of setup the author confirms the public display name guests may see. Before asking for a story, Roast makes an authenticated `list_brews(limit=0)` call on `coffee_chat_owner`. A successful empty response confirms write credentials without loading any stories or link metadata. If the connection is missing, invalid or unavailable, Roast explains how to configure or retry it and waits. The service operator supplies setup instructions and keys privately. Never ask the author to paste a key into chat. Guests skip this step.

**Returning owner.** The author enters a separately provisioned read-only key on My Page. The page holds it in memory and reads the owner's approved records and link list from the Worker. The public landing and guest links grant no access to My Page or its link inventory. A guest token authorizes only the Brew conversation read and its documented finish operation. Keep write credentials out of the website and keep private responses out of shared caches.

## One exchange, end to end

1. **Roast prepares the author's experience.** Once connected, start with “What is a decision from work that you still think about?” An optional LinkedIn URL or excerpt can suggest a question. If the URL is unreadable, continue with the author's own account. Ask what the author did and what mattered in that situation. Show the exact wording and ask for approval. Only the approved text is saved through `save_bean`. Raw profiles and discarded drafts stay out of Coffee Chat storage.
2. **Send a link.** The author asks Brew for an invitation and sends it. They can create separate links with optional private labels and close each independently. Every active link points to the same live knowledge base.
3. **Brew in the guest's Codex.** On the first active read, Brew names the author using the public display name supplied by the Worker. For every question and follow-up, Brew calls `read_brew` with the current invitation and uses the returned Beans to explain the relevant choice and reason. It acknowledges missing evidence and leaves the judgment of fit to the guest. When the guest supplies another invitation, resolve it anew and use only the evidence from that link. A guest who has an owner connection of their own still uses only guest tools in this conversation.

**What Roast asks before saving**

> Anyone with one of your active links, including a forwarded link, can read and keep every approved note in full. This applies to links you've sent and ones you'll create. Closing a link can't take back text someone has received. Save this wording?

The same flow works in English and Korean. Preserve the author's approved wording in D1 and respond in the guest's language. A follow-up can switch languages without changing the evidence. If the guest later wants to share an experience, they can use the author flow to create a separate invitation.

## The knowledge base and its two skills

Use [Anthropic’s Knowledge Wiki](https://github.com/anthropics/claude-quickstarts/blob/4a4224bdf0e9cfb3332167b69c90457403813625/managed-agents/knowledge-wiki/README.md) as the reference for both skills. Its [analyzer](https://github.com/anthropics/claude-quickstarts/blob/4a4224bdf0e9cfb3332167b69c90457403813625/managed-agents/knowledge-wiki/prompts/analyzer_system.md) distills reusable decisions and reasons from source material. Its [organizer](https://github.com/anthropics/claude-quickstarts/blob/4a4224bdf0e9cfb3332167b69c90457403813625/managed-agents/knowledge-wiki/prompts/organizer_system.md) gives notes descriptive names and preserves differences in scope and unresolved disagreements. The answering agent reads the resulting wiki with source attribution.

Keep one small collection of approved notes per author in D1. A **Bean** is a short, titled note in the author's own terms. A useful decision note says what was happening, what the author chose, and what tipped that choice. Keep a thought as a thought and an outcome as an outcome. If the reason is missing, Roast can ask once or leave it open. The title and these details fit in the approved text and need no extra database fields.

Roast writes after review. Brew reads on the guest's behalf and can trace each claim to the approved Bean that supports it. If two experiences point in different directions, keep each choice with its circumstances. Offer the relevant story when asked what an answer is based on. A guest's question never silently updates the author's knowledge base. Brew reads the author's small collection directly from D1 through the Worker. This requires no separate wiki service, background consolidation, or search index. If Brew repeatedly misses a distinction, use the [evaluation plan](eval-and-skill-improvement.md) to test the note wording and the skill instructions before adding infrastructure.

## What can cross the boundary

| MCP tool | Who may call it | Durable effect or result |
| --- | --- | --- |
| `save_bean` | Author with a write credential configured in their Codex MCP connection | Save the approved wording under that author and return the Bean ID. A correction to the same Bean replaces its current text only after fresh approval. |
| `list_beans` | Author with their own credential | Return that author's saved Beans for owner review, including in a later Codex session. Guests use the separate Brew read operation. |
| `create_brew` | Author requesting a link | Use the management ID supplied by the author's Codex to issue one link. Return its URL only on creation. The optional private label and close-on-finish setting (off by default) are set when the link is issued. A lost response can be resolved by that ID without guessing from labels. |
| `read_brew` | Holder of that Brew token | A status check returns only the state. An active content read returns the active state, the author's approved public display name and all their current approved Beans with IDs. An empty library still identifies the author and returns no notes. Private labels and owner IDs stay out of the response. Inactive links return no name or story. Deleted and unknown links are unavailable. |
| `list_brews` / `manage_brew` | Author with their write credential | List only the author's invitations by ID, recipient label, and current state. The author can deactivate, reactivate, or permanently delete one invitation by ID. |
| `finish_brew` | Holder of that Brew token | When the guest explicitly ends the coffee chat, deactivate only this link if the author enabled close-on-finish. Otherwise leave it active. Repeating the request leaves an inactive link inactive. |

A **Bean** holds the current approved wording, an ID, and an owner. A **Brew** binds a token digest to one author. A Bean added or corrected after a link was sent is available on its next active read. The plugin’s choice of a relevant Bean is a quality decision. Any link holder is entitled to the author’s entire shareable knowledge base. Provision the author's write credential separately. Keep it out of the plugin bundle and the invitation. The Brew token goes in the Vercel link's URL fragment and is passed to the Worker by the plugin. A recipient label helps the author tell invitations apart. Anyone who receives a forwarded link can exercise its holder permissions while active.

**Link controls stay in Codex.** “Which of my links are active?” lists invitations through MCP. Deactivation blocks subsequent reads and keeps the entry visible. Reactivation makes the same link usable again. Deletion permanently removes the invitation from the list, preserves the original Beans and all other invitations, and never reuses the token. The plugin checks access with the Worker before each story-based answer, including follow-ups. If access cannot be confirmed, it stops instead of answering from a previous result. Closing the app or going quiet does not count as an explicit finish. My Page shows link states for reference. State changes stay in the plugin.

Link changes govern future access. They cannot erase text already delivered to someone else's Codex. Roast drafts, questions, and transcripts remain subject to each person's Codex environment. Keep story text and raw credentials out of application logs. On a connection error, the plugin reports that status could not be checked. It only reports a successful change after the Worker confirms it.

## Acceptance criteria

The test of success is a guest explaining what the author prioritized and identifying something they would want to discuss together. Observe this alongside the [access and grounding checks](eval-and-skill-improvement.md). A preloaded conversation or local-only read cannot verify the hosted handoff. If installation, hosting, or privacy checks fail, record the incomplete step.

Defer browser chat, account signup, a profile editor, background LinkedIn sync, matching, a hosted model, and automated skill tuning. The repository contains a design and an evaluation plan. No application, deployment, or product test is claimed here.
