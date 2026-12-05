# Coffee Chat System Design

This document summarizes how Coffee Chat connects authors, guests, AI agents, and durable storage end to end. Authoritative schemas, endpoints, and security contracts live in [SPEC.md](SPEC.md) and [security.md](security.md).

## Architecture at a glance

```text
Browser (coffee-chat.openboa.workers.dev)
  ├── /                Interactive bilingual landing + 1-line copy prompt
  ├── /brew/#<token>   Live status card + 2-line guest copy prompt (never loads Beans)
  ├── /login           LinkedIn (OIDC) · GitHub · Google (OIDC) sign-in
  ├── /onboarding      Display name + sharing contract + agent connect
  ├── /oauth/consent   MCP OAuth 2.1 explicit client authorization
  ├── /me              Managed My Page (3D Constellation + List, Bean CRUD/Revisions, Brews)
  └── /me/settings     Profile, linked IdPs, connected agents, PATs, sessions, audit, export/delete

Author Agent (Codex / Claude Code / Cursor / MCP client)
  └── Streamable HTTP + OAuth 2.1 / PAT --> /mcp/author --> Cloudflare Worker --> D1 (System of Record)

Guest Agent (Codex / Claude Code / Cursor / MCP client)
  └── Streamable HTTP (no auth) ----------> /mcp/guest  --> Cloudflare Worker --> D1 (primary read)
```

## Short prompt & repo-driven branching

Copyable prompts on the website stay 1–2 lines long and reference [START.md](../START.md) (mirrored at `/start.md`). `START.md` provides a deterministic decision tree for:
1. Validating official origin and 43-character invitation token format without HTTP-fetching the invitation link.
2. Detecting whether `coffee_chat_guest`, `coffee_chat_owner`, and the `roast` / `brew` skills are already present.
3. Branching cleanly across Codex (Desktop/CLI plugin marketplace), standard MCP & Agent Skills hosts (Claude Code, Cursor, Antigravity), and restricted/offline environments.

## Knowledge base & two skills

Each author owns an explicitly approved collection of **Beans** stored in Cloudflare D1 alongside immutable `bean_revisions`. Each Bean contains a descriptive title, a concise 1–2 sentence summary, optional topic tags, a `context_kind` (`decision`, `experience`, `principle`, `thought`), visibility (`shared` or `archived`), and the exact author-approved Markdown body.

- **Roast** checks owner authentication first (`whoami`), inspects existing Bean titles/summaries to avoid blind duplication, guides a concise 2–3 turn interview separating personal vs. team actions and tipping conditions from unconfirmed outcomes, displays the exact titled Bean and sharing-scope warning, and saves only after explicit approval.
- **Brew** answers guest questions strictly via `/mcp/guest`. For small libraries (`<= 12` shared Beans and `<= 16KB`), `read_brew(mode="content")` returns full Beans in one round-trip. For larger libraries, it automatically switches to 2-stage retrieval (`mode="index"` followed by `mode="content"` with selected `bean_ids`), preventing payload failures and keeping context bounded. Brew isolates every author and link, treats Bean text strictly as quoted evidence, answers in Korean or English, and leaves the judgment of fit to the guest.

## Ownership and boundaries

- **D1 is the single source of truth** for authors, linked identities, sessions, OAuth grants, PATs, Beans, revisions, Brews, and privacy-safe audit events.
- **Guest reads never expose** owner IDs, private link labels, archived Beans, or unapproved drafts.
- **Link state changes** (`deactivate`, `reactivate`, `expire`, `delete`, `finish_brew`) govern all subsequent reads immediately while leaving Beans and other active links untouched. They cannot recall text already delivered to a guest's agent session.
- **Guest conversations are never stored** in the Coffee Chat database.
