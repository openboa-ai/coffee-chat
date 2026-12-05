# How to build the first Coffee Chat

**Build target.** An author approves a short account of a decision, sends a link, and closes Codex. In their own Codex, a guest asks what tipped that decision and follows up. Success is hearing the guest explain the author's reasoning accurately and name something they would ask in person. This is the implementation design for the [agreed experience](../intent.md). No part of the hosted exchange has been verified yet.

## What we ship

| Location in the proposed repository | Implementation | Responsibility |
| --- | --- | --- |
| `web/` on Vercel | Static HTML, CSS and browser JavaScript. No build step. | Three pages. The landing page shows one exchange and copies the install prompt. The invitation page copies a prompt to start this Brew. My Page reads the author's saved Beans and link states. All three have English and Korean copy. [Static deployment](https://vercel.com/docs/builds/configure-a-build#skip-build-step) |
| `.agents/plugins/marketplace.json` and `plugins/coffee-chat/` | Plugin manifest in `.codex-plugin/plugin.json`, public connection in `.mcp.json`, and two `SKILL.md` files under `skills/roast/` and `skills/brew/`. | Codex conducts both conversations. Roast prepares approved notes. Brew issues links and answers questions. Installation needs no third skill. [Plugin packaging](https://developers.openai.com/plugins/build/plugins) |
| `worker/` on Cloudflare | One TypeScript Worker deployed with Wrangler. Use `createMcpHandler` for Streamable HTTP at `/mcp` and `GET /me` for the private page's data. | Authenticate the caller, enforce link state and execute prepared SQL using the D1 binding. The Worker runs no model and stores no conversation sessions. [MCP handler](https://developers.cloudflare.com/agents/model-context-protocol/apis/handler-api/) · [D1 binding](https://developers.cloudflare.com/d1/worker-api/d1-database/) |
| `worker/migrations/` | One SQL migration for one D1 database. | D1 is the only durable Coffee Chat store. Both Codex installations and My Page read through the same Worker. |

### Install once in each Codex

The landing prompt tells Codex to add the official repository as a marketplace and install the plugin. The planned marketplace name is `openboa`. On a host with the Codex CLI, the intended commands are `codex plugin marketplace add openboa-ai/coffee-chat` and `codex plugin add coffee-chat@openboa`. After any required reload, verify that both skills are visible and the bundled public MCP connection responds. The guest needs only this installation and an invitation.

The operator privately provisions authors. Each author approves the display name shown to guests and receives a write key and a separate read-only My Page key. On the author's device, configure an additional MCP connection to the **same Worker URL** using `codex mcp add coffee_chat_owner --url <worker-mcp-url> --bearer-token-env-var COFFEE_CHAT_AUTHOR_TOKEN`. Supply the variable to the author's Codex process outside the chat. Never include either key in a prompt or in the plugin.

When the user chooses Roast, verify author access before asking for a story. Call the existing `list_brews(limit=0)` tool on `coffee_chat_owner`. The Worker validates the write key and returns an empty list without reading stories or link metadata. If the tool is missing or the call fails, explain how to obtain or reconnect author access and stop before collecting a draft. Guests use the public connection alone.

## What gets saved and how it becomes an answer

1. **Roast listens.** Start with a memory. An optional LinkedIn URL or excerpt can suggest a question. Ask what tipped the choice, then show the exact titled note. Before saving it, explain that anyone holding an active link, including a forwarded link, can read and copy the full text of all approved Beans. This applies to existing and future links. Closing a link cannot recall text already received. Save only the wording the author approves. Drafts and the source profile stay out of Coffee Chat storage.
2. **Brew creates an invitation.** The author sends a link without selecting stories. The guest opens `/brew/#<token>` on Vercel and copies one invitation prompt into Codex. Codex uses Brew if it is available. If the plugin is missing, Codex offers to install it and waits for approval. If setup requires a fresh chat, the guest pastes the same prompt there. The page never fetches Beans.
3. **Brew answers on behalf of the person named in the invitation.** On the first active content read, introduce the author using their approved display name. For every question and follow-up, use only the public guest connection and that invitation's fresh content result, even when the guest also has an owner connection. A new link changes whose experiences Brew may use. Treat notes as evidence, answer in the guest's language and keep the supporting Bean IDs available if asked.

**Example of a complete Bean**

> **Why I delayed the rollout**
>
> We could ship on Friday or spend another day testing rollback. I asked us to wait because support would have no one on call over the weekend. For the internal preview, I was comfortable shipping that Friday.

Asked “Do you usually choose reliability over speed?”, Brew can explain what changed between the rollout and preview. Asked “Did waiting prevent an outage?”, it should say the author recorded no such outcome. **Taste** comes through in the condition that changed the choice. There is no Taste field, personality label or fit score.

This adapts the [Knowledge Wiki](https://github.com/anthropics/claude-quickstarts/blob/4a4224bdf0e9cfb3332167b69c90457403813625/managed-agents/knowledge-wiki/README.md) pattern of distilling and answering from attributed notes. From OpenBoa Knowledge's design guidance we use three questions here. Who owns a record? What crosses the boundary? What observation proves the experience worked? We do not need to import another knowledge system to answer them.

## Storage and access

| D1 table | Essential columns | Invariant |
| --- | --- | --- |
| `authors` | `id, display_name, writer_digest, viewer_digest` | The author approves the guest-visible name. Each credential digest is unique within its role. |
| `beans` | `owner_id, id, approved_text, revision, updated_at` | Primary key `(owner_id, id)`. One current version of the approved text, including its title. No raw profile, draft or separate language copy. |
| `brews` | `id, owner_id, token_digest, label, active, close_on_finish` | The author client supplies a random UUID as the primary key. Store a separate unique token digest and index the owner. The optional label is owner-only. |

Both owner references point to `authors.id`. Generate each key and invitation token from 32 random bytes and store only its SHA-256 digest. A forwarded invitation grants its holder access to the whole shareable library. Its label does not verify the guest's identity.

| Operation | Contract |
| --- | --- |
| Owner MCP · `list_beans`, `save_bean` | Derive the owner from the write key. Save accepts a stable Bean ID, approved text and expected revision. An expected revision of zero creates revision one. Return the ID and stored revision. A retry with identical text can confirm a lost response. On a conflicting edit, reread the Bean and get approval for the revised wording. |
| Owner MCP · `create_brew`, `list_brews`, `manage_brew` | Before sending create, generate a management ID and keep it for retries. Include it with the optional label and `close_on_finish` flag, which defaults to false and is fixed at creation. First creation returns the ID and URL. List returns IDs, labels and states without raw tokens. With `limit=0`, authenticate and return an empty list. Every management action checks ownership. |
| Guest MCP · `read_brew(token, mode)` | Status mode returns only the state. Content mode uses one primary D1 query scoped by token, owner and active state. An active result contains the author's approved display name and current Beans (ID and text), including an empty list when none exist. An inactive, deleted or unknown link returns no name or Beans. Omit owner IDs and recipient labels. |
| Guest MCP · `finish_brew(token)` | Only an explicit finish triggers this call. A conditional update deactivates this single link if the author enabled it. Repeating the call is safe. An ordinary goodbye need not change a link unless the guest clearly ends the session. |
| Browser · `GET /me` | The author enters their read-only key in a masked field. Keep it in page memory, send it as a bearer credential directly to the Worker, and clear it on reload. Return only this owner's approved notes and link metadata. Reject guest and writer keys on this route. |

**If the create response is lost.** Retry with the same ID and options. Enforce uniqueness in D1. If the original request never committed, this retry can create the invitation. If it committed, return the existing ID and state to its owner without issuing another token. If the URL was lost, deactivate that exact ID, confirm it is inactive, then issue a replacement with a fresh ID. Never guess from labels or list order. A conflicting request must leave the existing row untouched and disclose no other owner's data.

The public MCP connection advertises the two guest tools. The authenticated owner connection advertises the owner tools. The Worker enforces permissions on every call. Use primary reads with no application cache. Deactivation blocks subsequent reads. Brew stops when access cannot be confirmed, although text already delivered remains in the guest's Codex. If the library no longer fits in one tool response, report that limit explicitly.

**My Page in a browser.** The Vercel page sends `Authorization` across origins. For its configured origin, answer the browser's unauthenticated `OPTIONS /me` preflight with `204`, the exact allowed origin, `GET` as an allowed method and `Authorization` as an allowed header. The subsequent `GET /me` must authenticate the read-only key. Include the allowed origin on its success and error responses. Grant no CORS access to other origins. [Fetch standard](https://fetch.spec.whatwg.org/#cors-preflight-fetch)

Render private notes as plain text and return private data with `Cache-Control: no-store`. Omit credentials, story text and tool payloads from application logs. The invitation page needs no third-party scripts or analytics.

## Build order and acceptance

| Build step | Acceptance check |
| --- | --- |
| 1. Install and connect | Give a new guest only an invitation and verify the handoff after install. With no owner connection, Roast explains the missing setup before asking about an experience. A provisioned author passes the same check. |
| 2. Save and share | Approve a Bean and verify its exact wording through the link with the author's Codex closed. Drop the response to a new link request while another unlabeled link is active. Recover by the known ID and verify the other link still works. |
| 3. Check access | Open another author's link from a Codex that already has its own author credentials. Switch invitations and verify the answers draw only on the current link. From the deployed Vercel page, check that preflight succeeds, a valid viewer key works, a guest token fails and another origin cannot read the response. |
| 4. Verify the conversation | Compare reading the same Beans with an unscripted bilingual exchange. Ask the guest which condition they learned from a follow-up and have the author check their explanation. Exercise corrections, unknown evidence and independent link closure as described in the [evaluation plan](eval-and-skill-improvement.md). |

If a reason is missing from the approved note, revise Roast's follow-up. If it is present and the answer misses it, hold the notes fixed and revise Brew. Compare the same case before and after and rerun a fresh one. A permissions failure belongs in the Worker. Automated grading, signup, LinkedIn ingestion infrastructure, vector search and browser chat are outside the scope of this design. Record any unverified deployment or installation step explicitly.
