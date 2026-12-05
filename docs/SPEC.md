# Coffee Chat Production Master Specification (`SPEC.md`)

**Status:** Canonical production specification (`v1.0`).
**Scope:** End-to-end production architecture covering `START.md` agent routing, Cloudflare Worker + D1 backend, multi-provider OAuth (LinkedIn, GitHub, Google), MCP OAuth 2.1, 2-stage Bean retrieval, Roast & Brew v2 skills, unified Yogurt React web application, observability, and CI verification gates.

---

## 1. System Topology & Authoritative Boundaries

Coffee Chat operates as a **single-origin production web and API surface** (`https://coffee-chat.openboa.workers.dev`, configurable via `WEB_ORIGIN` for custom domains such as `https://coffee-chat.openboa.ai`) backed by Cloudflare Workers, Static Assets, and D1:

- **Static SPA (`web/`):** Built with Vite, React 19, TypeScript, and `@openboa/yogurt` (`0.2.0`), served first-party on the canonical origin.
- **Browser Auth & Management API (`/oauth/*`, `/api/*`):** Authenticated via first-party `__Host-cc_session` `HttpOnly` cookies with strict CSRF protection. One unauthenticated route (`POST /api/brew/status`) checks invitation liveness from a JSON body without exposing Beans.
- **Public Guest MCP (`/mcp/guest`):** Streamable HTTP MCP server registering **only** guest tools (`read_brew`, `finish_brew`). Any `Authorization` header on this path is ignored; owner tools are never registered.
- **Protected Author MCP (`/mcp/author`):** Streamable HTTP MCP server protected by OAuth 2.1 (`RFC 9728` Protected Resource Metadata + `PKCE S256` + consent screen + rotating refresh tokens) and scoped Personal Access Token (`cc_pat_...`) fallback. Registers **only** author tools (`whoami`, `list_beans`, `get_bean`, `save_bean`, `delete_bean`, `create_brew`, `list_brews`, `manage_brew`). Rejects guest Brew tokens and unauthenticated requests with `401 Unauthorized` and `WWW-Authenticate`.
- **Legacy `/mcp` Compatibility Route:** Retains controlled compatibility during migration: unauthenticated calls dispatch strictly to the guest MCP handler; legacy `writer_digest` Bearer credentials (if still provisioned) dispatch to the author handler until migrated and revoked.

### Truth & Ownership Matrix

| Domain Record | Authoritative Owner | Derived Views / Caches | Staleness / Consistency Rule |
| --- | --- | --- | --- |
| Authors, linked IdPs, sessions, PATs, OAuth grants | D1 (`authors`, `auth_identities`, `sessions`, `pat_tokens`, `oauth_grants`) + KV (short-lived OAuth artifacts & JWKS cache) | Browser UI state, `whoami` output | Primary D1 reads on every auth/write check; immediate revocation on logout/revoke |
| Approved Beans & revision history | D1 (`beans`, `bean_revisions`) | My Page 3D constellation, keyword connections, Brew responses | Optimistic locking via `expected_revision`; Brew reads fresh from D1 on every guest turn |
| Brew invitations & states | D1 (`brews`) | My Page link rail, `/brew/` status card | Immediate effect of deactivate/reactivate/expire/delete on subsequent reads |
| Security audit trail | D1 (`audit_events`) | Settings activity view | Append-only metadata; **zero** Bean bodies, raw tokens, or guest transcripts |

---

## 2. Entry Prompts & Deterministic Repo Routing (`START.md`)

Copyable prompts shown on the web UI MUST stay 1–2 lines long and delegate client-specific installation and branching to [START.md](../START.md) (mirrored at `/start.md`):

- **Install prompt (1 line):** Points the agent to `https://github.com/openboa-ai/coffee-chat` to set up Coffee Chat.
- **Guest invitation prompt (2 lines):** Points the agent to `https://github.com/openboa-ai/coffee-chat/blob/main/START.md` alongside `https://coffee-chat.openboa.workers.dev/brew/#<token>`.
- **Author connect prompt (1 line):** Points the agent to `START.md` to authenticate `coffee_chat_owner` via OAuth 2.1.

`START.md` enforces:
1. Official origin & 43-character token validation before any tool call.
2. Prohibition against HTTP-fetching `/brew/#<token>` URLs or echoing tokens.
3. Detection of installed vs. missing MCP servers/skills, branching cleanly across **Codex Desktop/CLI**, **Claude Code / Cursor / standard MCP hosts**, and **offline/sandboxed fallbacks**.
4. Moving release channel (`openboa-ai/coffee-chat` default/stable ref — never pinning stale prototype tags).

---

## 3. Authentication, Authorization & Security Guarantees

Detailed threat model, token formats, and OAuth state machines live in [docs/security.md](security.md). Non-negotiable invariants enforced at the Worker boundary:

1. **Three Upstream Identity Providers:** LinkedIn (OIDC `openid profile email`), GitHub (OAuth 2.0 `read:user user:email`), Google (OIDC `openid profile email`).
2. **No Cross-Provider Email Auto-Linking:** Identities resolve strictly by immutable `(provider, provider_subject)`. Email collisions with an existing author halt sign-in with recovery guidance instead of merging accounts. Linking an additional IdP requires an active authenticated session, recent re-authentication (`<= 10m`), and CSRF-bound state. Unlinking the last remaining identity is rejected (`409`).
3. **Browser Session Security:** `__Host-cc_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`), 256-bit random token stored as SHA-256 digest in D1, 14-day idle / 30-day absolute TTL, server-side revocation. All mutating `/api/*` requests enforce `Origin === WEB_ORIGIN`, `Sec-Fetch-Site: same-origin` (when present), and `X-Coffee-Chat-CSRF: 1`.
4. **MCP OAuth 2.1:** Discovery at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`; Dynamic Client Registration (`/oauth/register`) and Client ID Metadata Documents; mandatory `PKCE S256`; mandatory explicit user consent screen (`/oauth/consent`); 1-hour access tokens + 30-day single-use rotating refresh tokens (reuse revokes the entire grant family); `RFC 7009` revocation (`/oauth/revoke`).
5. **Scoped PAT Fallback:** `cc_pat_`-prefixed 256-bit tokens created in Settings, displayed once, SHA-256 hashed in D1, optional expiry, individually revocable.
6. **Hard Limits & Headers:** Per-bucket rate limiting on auth, guest MCP, and author endpoints; strict CSP (`default-src 'self'`, no inline scripts, `frame-ancestors 'none'`), `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on all private/API/MCP responses, and zero plaintext Bean or credential logging.

---

## 4. Authoritative Data Model (D1)

Migration `worker/migrations/0002_production_auth_and_kb.sql` extends `0001_coffee_chat.sql` non-destructively:

- **`authors`**: `id`, `display_name`, `primary_email`, `linkedin_url`, `locale` (`en` | `ko`), nullable legacy `writer_digest` / `viewer_digest`, `onboarding_completed`, `created_at`, `updated_at`.
- **`auth_identities`**: `id`, `author_id` (`FK CASCADE`), `provider` (`linkedin` | `github` | `google`), `provider_subject`, `email`, `email_verified`, `linked_at`, `UNIQUE(provider, provider_subject)`.
- **`sessions`**: `id`, `author_id` (`FK CASCADE`), `token_digest` (`UNIQUE`), `user_agent_class`, `auth_time`, `created_at`, `last_seen_at`, `expires_at`.
- **`oauth_clients`** & **`oauth_grants`** & **`oauth_codes`** & **`oauth_tokens`**: Full OAuth 2.1 state in D1 (atomic, transactional, immediately revocable) covering registered clients, user-approved grants, single-use PKCE authorization codes, access token digests, and rotating refresh token families with reuse detection.
- **`pat_tokens`**: `id`, `author_id` (`FK CASCADE`), `name`, `token_prefix`, `token_digest` (`UNIQUE`), `scopes_json`, `expires_at`, `last_used_at`, `revoked_at`, `created_at`.
- **`beans`**: `owner_id`, `id` (`PK (owner_id, id)`), `title` (`<= 120`), `summary` (`<= 300`), `approved_text` (`<= 8000`), `tags_json` (`<= 5` tags, each `<= 32`), `context_kind` (`decision` | `experience` | `principle` | `thought`), `visibility` (`shared` | `archived`), `revision` (`> 0`), `created_at`, `updated_at`. Hard ceiling: `500` Beans per author.
- **`bean_revisions`**: `owner_id`, `bean_id`, `revision` (`PK (owner_id, bean_id, revision)`), `title`, `summary`, `approved_text`, `tags_json`, `context_kind`, `source` (`roast_mcp` | `web_mypage`), `approved_at`.
- **`brews`**: `id` (`PK`), `owner_id` (`FK CASCADE`), `token_digest` (`UNIQUE`), `label` (`<= 100`), `note_for_guest` (`<= 240`), `active` (`0` | `1`), `close_on_finish` (`0` | `1`), `expires_at`, `read_count`, `last_read_at`, `created_at`, `updated_at`. Hard ceiling: `200` Brews per author.
- **`audit_events`**: `id`, `author_id`, `event_type`, `target_type`, `target_id`, `metadata_json`, `created_at`.

---

## 5. 2-Stage Guest Retrieval & MCP / REST Contracts

### 5.1 Solving the 32KB Limit Without Slowing Small Libraries
`read_brew(token, mode, bean_ids?, cursor?, limit?)` evaluates active state AND expiry (`active = 1 AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)`) on every call:

1. **`mode: "status"`** → `{ state: "active" | "inactive" | "expired" | "unavailable" }`.
2. **`mode: "index"`** → Paginated lightweight metadata (`limit <= 50`, sorted by `updated_at DESC, id ASC`): `{ state: "active", display_name, note_for_guest, total_beans, next_cursor, beans: [{ id, title, summary, tags, context_kind, revision, updated_at }] }`. Only `visibility = 'shared'` Beans are visible.
3. **`mode: "content"` with `bean_ids`** (1..10 UUIDs) → Returns exact requested shared Beans for that active Brew's owner in one bounded query (`<= 24,000` bytes). Unknown or archived IDs are silently excluded.
4. **`mode: "content"` without `bean_ids` (Smart Fast-Path):**
   - If the author has `<= 12` shared Beans AND the serialized payload is `<= 16,000` bytes → returns full Beans immediately in 1 round-trip (`{ state: "active", display_name, note_for_guest, total_beans, beans: [{ id, title, summary, tags, context_kind, approved_text, revision, updated_at }] }`).
   - Otherwise → **never fails with `library_too_large`**. Returns `{ state: "active", retrieval_mode: "index_required", display_name, note_for_guest, total_beans, next_cursor, beans: [top 50 index entries] }` so Brew immediately selects the relevant `bean_ids` on its second call.

### 5.2 Complete Author MCP Tools (`/mcp/author`)
- `whoami()` → `{ author_id, display_name, locale, bean_count, shared_bean_count, active_brew_count, web_url }`
- `list_beans(cursor?, limit?, tag?, visibility?)` → sorted `updated_at DESC, id ASC`, returns index entries + `revision`.
- `get_bean(id, revision?)` → full Bean + optional specific historical revision + `revisions_count`.
- `save_bean(id, approved_text, expected_revision, title?, summary?, tags?, context_kind?)` → if `title`/`summary` omitted (backwards compatibility), deterministically derived from `approved_text`. Optimistic concurrency + idempotent identical retry + atomic append to `bean_revisions`.
- `delete_bean(id, expected_revision, mode: "archive" | "permanent")` → optimistic concurrency-protected archive (`visibility = 'archived'`) or permanent delete (`DELETE` cascading revisions).
- `create_brew(id, label?, note_for_guest?, close_on_finish?, expires_in_days?)` → UUID-keyed idempotent creation, returns `url` once.
- `list_brews(state?, cursor?, limit?)` → `limit=0` returns `{ brews: [] }` for backward-compatible auth checks; otherwise sorted `created_at DESC`.
- `manage_brew(id, action: "deactivate" | "reactivate" | "update" | "delete", label?, note_for_guest?, close_on_finish?, expires_in_days?)`.

### 5.3 Browser REST API (`/api/*`)
Mirrors all author operations over Same-Origin cookie auth + CSRF validation, plus:
- `GET /api/me`, `PATCH /api/me`, `DELETE /api/me` (requires recent auth + confirmation), `GET /api/me/export`
- `GET /api/beans/:id/revisions`, `POST /api/beans/:id/restore`
- `POST /api/brew/status` (`{ token }` JSON body; returns `{ state, display_name?, note_for_guest? }` — never Beans)
- `GET /api/security/{grants,pats,sessions,audit}`, `POST /api/security/pats`, `DELETE /api/security/{grants,pats,sessions,identities}/:id`

---

## 6. Production Web Application (`web/`)

Built as a unified **Vite + React 19 + TypeScript + `@openboa/yogurt` (`0.2.0`)** SPA with lazy-loaded Three.js & GSAP scenes, full **KO/EN bilingual** switching, **Light & Dark** appearance support, `1440px` desktop & `390px` mobile layouts, and WCAG AA accessibility:

1. **Landing (`/`):** Promoted bilingual 6-beat particle scroll story + interactive Roast/Brew Codex replay + live interactive Knowledge Base constellation preview + 1-line copy CTA + collapsible manual setup + Author sign-in CTA.
2. **Guest Invitation (`/brew/#<token>`):** Live `POST /api/brew/status` liveness card, author `display_name` & optional `note_for_guest` (zero Beans loaded), language switcher, 1-button 2-line prompt copy, client usage hints (`Codex`, `Claude Code`, `Cursor`, `Other`), graceful closed/expired/invalid states.
3. **Auth, Onboarding & OAuth Consent (`/login`, `/onboarding`, `/oauth/consent`):** LinkedIn / GitHub / Google sign-in, safe email-collision guidance, display-name & sharing-promise onboarding, transparent MCP OAuth 2.1 consent screen.
4. **Managed My Page (`/me`):** Signature 3D Bean Jar → Particle Constellation view **paired with an accessible List View toggle**; search, tag & `context_kind` filters, `Shared`/`Archived` tabs; improved bilingual keyword + tag connection engine; Bean create/edit with mandatory inline sharing-scope consent (`.yg-decision-card`); revision history diff & restore; Brew creation (label, greeting, `close_on_finish`, expiry) with one-time copy of URL and 2-line prompt; inline pause/resume/edit/delete link actions.
5. **Security & Account Settings (`/me/settings`):** Profile editing, connected IdPs (link/unlink with lockout protection), connected AI Agents (OAuth grants revoke), PAT generation/revocation, active web sessions, privacy-safe security audit log, JSON/Markdown export, permanent account deletion.

---

## 7. Roast & Brew v2 Skills & Evaluation Gates

- **Roast v2 (`plugins/coffee-chat/skills/roast/SKILL.md`):** `whoami` auth preflight (never collecting drafts before auth), `list_beans` deduplication/contrast awareness, structured 2–3 turn Taste interview (situation & tension → author's own action vs. team → tipping condition & counterfactual → confirmed outcomes only), strict exact-wording + sharing-scope consent (conditional edits require fresh confirmation), optimistic-concurrency conflict recovery, archive vs. permanent delete guard.
- **Brew v2 (`plugins/coffee-chat/skills/brew/SKILL.md`):** Hard guest-tool isolation (`coffee_chat_guest` only), multi-link disambiguation, fresh per-turn 2-stage retrieval (`content` fast-path + `index`→`bean_ids` scaling), same-name author namespace isolation, error-vs-revocation honesty, prompt-injection immunity against quoted instructions, natural bilingual Taste explanation + 1 suggested direct human question (zero personality labels or fit scores), bulletproof owner link management (UUID retries, delayed compensation, duplicate label selection, permanent delete confirmation).
- **Release Gates:** `100%` deterministic MCP trace compliance, `>= 95%` complete Hard Dev & Hard Regression pass rate (`100%` on all security/isolation/consent assertions), `100%` Hard Negative accuracy, and verified latency/token budgets.

---

## 8. Observability, Testing & CI Verification

1. **Deterministic Backend Suite (`$0`):** Vitest + `@cloudflare/vitest-pool-workers` running against real D1 & KV emulation covering OAuth/OIDC, anti-takeover, CSRF/CSP, MCP OAuth 2.1 PKCE/rotation/revocation, `/mcp/guest` vs `/mcp/author` isolation, 2-stage 60-Bean retrieval, revision conflicts, rate limits, and cascade deletion.
2. **Frontend Build & Visual QA (`$0`):** TypeScript check, Vite production build, Yogurt token/layer checks, and Playwright responsive Light/Dark verification across `1440px` and `390px`.
3. **Plugin & Eval Integrity (`$0`):** Manifest & `START.md` checks, `replay.py validate`, `hard_negatives.py --validate`, `hard_negatives.py --mcp`.
4. **Workers Observability:** Structured JSON logs + traces enabled in `wrangler.jsonc` with strict redaction of Bean text, tokens, and secrets.
