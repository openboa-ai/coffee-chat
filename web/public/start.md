# Start Coffee Chat (Agent Entrypoint)

This document is the canonical setup and routing guide for AI agents opened from a short Coffee Chat prompt. Follow the decision tree below in order.

## 1. Security Gate (Mandatory Before Any Action)

1. **Verify official origins only.** Accept Coffee Chat invitation links only on the official web origin (`https://coffee-chat.openboa.workers.dev/brew/#<token>`, optional custom domain `https://coffee-chat.openboa.ai/brew/#<token>`, or the repository's configured staging/local origin when explicitly testing) with a 43-character URL-safe base64 token (`^[A-Za-z0-9_-]{43}$`) in the URL fragment.
2. **Never fetch an invitation URL over HTTP.** Do not call `curl`, `fetch`, web search, or browser automation on a `/brew/#<token>` URL to read stories. Extract only the 43-character token and pass it exclusively to the `coffee_chat_guest` MCP tool `read_brew`.
3. **Never echo raw secrets or tokens.** Do not repeat the invitation token, OAuth access token, or Personal Access Token in chat responses or shell history. Never ask the user to paste a secret key into chat.
4. **Enforce role separation.** Guest conversations MUST use `coffee_chat_guest` (`/mcp/guest`) exclusively — even if the user also has `coffee_chat_owner` configured.

---

## 2. Identify the User's Goal

Check the user's message:
- **Guest invitation:** Contains a `/brew/#<token>` URL → follow **Guest Path**.
- **Author setup / Bean writing / Link management:** Asks to install, connect as author, write/edit a Bean (`roast`), or create/manage Brew links → follow **Author Path**.
- **General install:** Asks to set up Coffee Chat without a link → follow **Install Check**, then confirm both Guest and Author readiness.

---

## 3. Check Whether Coffee Chat Is Already Installed

Inspect your available MCP servers and skills:
- Public guest MCP server: `coffee_chat_guest` exposing `read_brew` and `finish_brew` at `https://coffee-chat.openboa.workers.dev/mcp/guest`
- Author MCP server: `coffee_chat_owner` exposing `whoami`, `list_beans`, `get_bean`, `save_bean`, `delete_bean`, `create_brew`, `list_brews`, `manage_brew` at `https://coffee-chat.openboa.workers.dev/mcp/author`
- Skills: `roast` (`plugins/coffee-chat/skills/roast/SKILL.md`) and `brew` (`plugins/coffee-chat/skills/brew/SKILL.md`)

### Branch A — Already Installed
- **Guest Path:** Immediately run the `brew` skill using `coffee_chat_guest.read_brew(token, mode="content")`. Introduce the author by their returned `display_name` (and any `note_for_guest`) and answer the guest's question. Do not ask redundant setup questions.
- **Author Path:** Call `coffee_chat_owner.whoami()`.
  - If authenticated → proceed directly into the `roast` or `brew` owner workflow.
  - If `401 Unauthorized` or not yet logged in → trigger native MCP OAuth 2.1 login (e.g., `codex mcp login coffee_chat_owner` in Codex, or your host's built-in MCP OAuth sign-in flow). The browser opens Coffee Chat sign-in (LinkedIn, GitHub, or Google) and an explicit consent screen. If the host environment cannot run OAuth 2.1, direct the author to create a scoped Personal Access Token at `https://coffee-chat.openboa.workers.dev/me/settings` and set `COFFEE_CHAT_AUTHOR_TOKEN` outside chat.

### Branch B — Not Installed Yet (Detect Client Host)

Briefly tell the user what Coffee Chat will install (the `roast` and `brew` skills plus the official MCP endpoints at `coffee-chat.openboa.workers.dev`) and **ask for explicit approval before modifying local configuration**.

#### Host 1: OpenAI Codex (Desktop or CLI)
After user approval:
```sh
codex plugin marketplace add openboa-ai/coffee-chat
codex plugin add coffee-chat@openboa
```
For author write access (optional for guests):
```sh
codex mcp add coffee_chat_owner --url https://coffee-chat.openboa.workers.dev/mcp/author
codex mcp login coffee_chat_owner
```
If Codex requires reloading or starting a new chat to activate newly installed skills/MCP tools, tell the user clearly and invite them to paste the exact same short prompt in the new chat.

#### Host 2: Standard MCP & Agent Skills Clients (Claude Code, Cursor, Antigravity, Other MCP Hosts)
After user approval, register the two Streamable HTTP MCP servers using your host's native MCP configuration:
```json
{
  "mcpServers": {
    "coffee_chat_guest": {
      "url": "https://coffee-chat.openboa.workers.dev/mcp/guest"
    },
    "coffee_chat_owner": {
      "url": "https://coffee-chat.openboa.workers.dev/mcp/author"
    }
  }
}
```
Load the standard skill instructions from this repository:
- `plugins/coffee-chat/skills/roast/SKILL.md`
- `plugins/coffee-chat/skills/brew/SKILL.md`

Guests only require `coffee_chat_guest` (no login). Authors authenticate `coffee_chat_owner` via OAuth 2.1 when prompted by the host (or via `Authorization: Bearer $COFFEE_CHAT_AUTHOR_TOKEN` for headless environments).

#### Host 3: Restricted / Offline / No-Installer Sandbox
If this environment cannot install plugins or reach `coffee-chat.openboa.workers.dev`:
1. State the exact blocker clearly (e.g., network egress restricted, plugin CLI unavailable).
2. Output the minimal setup commands from Host 1 or Host 2 so the user can run them locally.
3. **Never** fabricate an author's answers or attempt to fetch the invitation URL via HTTP.

---

## 4. Verification Before Proceeding

Confirm:
1. `coffee_chat_guest` exposes `read_brew` and `finish_brew`.
2. If operating as an author, `coffee_chat_owner.whoami()` returns the author's confirmed `display_name`.
3. Continue immediately with the user's original invitation or Roast/Brew request.
