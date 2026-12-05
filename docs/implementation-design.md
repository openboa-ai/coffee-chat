# Coffee Chat Implementation Design

This document maps the [Master Specification](SPEC.md) and [Security Architecture](security.md) to concrete files, packages, and operational invariants across the repository.

## Repository layout

| Path | Technology | Responsibility |
| --- | --- | --- |
| `START.md` | Markdown decision tree | Deterministic agent routing for 1–2 line copy prompts (mirrored into `web/public/start.md`). |
| `.agents/plugins/marketplace.json`, `plugins/coffee-chat/` | Agent Plugin + SKILL.md + `.mcp.json` | Distributes `roast` and `brew` skills alongside public `/mcp/guest` and OAuth-protected `/mcp/author` endpoints. |
| `worker/` | TypeScript on Cloudflare Workers (`agents`, `@modelcontextprotocol/server`, `zod`) | Serves Static Assets, `/oauth/*` (LinkedIn/GitHub/Google + MCP OAuth 2.1 AS), `/api/*` (Same-Origin cookie + CSRF), `/mcp/guest`, `/mcp/author`, and legacy `/mcp`. |
| `worker/migrations/` | D1 SQL (`0001_coffee_chat.sql`, `0002_production_auth_and_kb.sql`) | Additive relational schema for authors, identities, sessions, OAuth 2.1 state, PATs, Beans, revisions, Brews, and audit events. |
| `worker/test/` | Vitest + `@cloudflare/vitest-pool-workers` | Offline `$0` deterministic integration suite running against local D1 and KV bindings. |
| `web/` | Vite + React 19 + TypeScript + `@openboa/yogurt` (`0.2.0`) + lazy Three.js/GSAP | Single bilingual (KO/EN), Light/Dark SPA serving `/`, `/brew/`, `/login`, `/onboarding`, `/oauth/consent`, `/me`, and `/me/settings`. |
| `evals/coffee-chat/` | Python harness + local mock MCP | Deterministic MCP trace checks, Hard Negative controls, and multi-turn Hard skill evaluations. |

## Backend module decomposition (`worker/src/`)

- `worker/src/index.ts` — Top-level Cloudflare Worker router, security headers, rate-limit gate, structured redacting logger, and Static Assets fallback.
- `worker/src/domain/store.ts` — Pure D1 domain operations: Beans (2-stage retrieval, optimistic concurrency, revision snapshots, archive/delete, quotas), Brews (idempotent UUID creation, expiry, state updates, finish), Author profile/export/cascade delete, and audit logging.
- `worker/src/auth/crypto.ts` — CSPRNG token generation, SHA-256 hashing, constant-time comparison, PKCE `S256` verification, and OIDC RS256/ES256 JWT verification against cached JWKS.
- `worker/src/auth/providers.ts` — Upstream IdP adapters for LinkedIn (OIDC), GitHub (OAuth 2.0), and Google (OIDC), with injectable fetch/JWKS seams for offline deterministic tests.
- `worker/src/auth/sessions.ts` — `__Host-cc_session` cookies, OAuth transaction cookie binding, safe `return_to` validation, CSRF verification, and anti-takeover identity linking.
- `worker/src/auth/oauth21.ts` — MCP OAuth 2.1 Authorization Server (`/.well-known/*`, `/oauth/register`, `/oauth/authorize`, `/oauth/consent`, `/oauth/token`, `/oauth/revoke`) with mandatory consent, PKCE `S256`, short-lived access tokens, and single-use rotating refresh tokens with reuse detection.
- `worker/src/mcp/servers.ts` — Physically separated `makeGuestMcpServer` (`/mcp/guest`) and `makeAuthorMcpServer` (`/mcp/author`) factories.
- `worker/src/api/routes.ts` — Browser REST endpoints (`/api/me`, `/api/beans/*`, `/api/brews/*`, `/api/brew/status`, `/api/security/*`).

## Frontend architecture (`web/src/`)

- `web/src/styles/app.css` — Layered CSS strictly inside `@layer ui-sdk, yg.tokens, yg.base, yg.components, yg.patterns, yg.utilities;` with zero CSS gradients, zero static card drop shadows, and zero hardcoded color fallbacks bypassing Yogurt tokens.
- `web/src/lib/api.ts` — Typed Same-Origin fetch client automatically attaching `X-Coffee-Chat-CSRF: 1` on mutating requests and handling `401`/`409`/`429` cleanly.
- `web/src/lib/i18n.tsx` — Bilingual KO/EN dictionary and `?lang=` + user-preference synchronization.
- `web/src/lib/knowledge.ts` — Upgraded bilingual semantic connection engine combining explicit Bean tags with Korean particle stripping and EN/KO stopword filtering.
- `web/src/pages/` — `LandingPage.tsx` (promoted scroll story + Codex replay + live KB preview), `BrewInvitePage.tsx`, `LoginPage.tsx`, `OnboardingPage.tsx`, `OAuthConsentPage.tsx`, `MyPage.tsx` (lazy Three.js constellation + List view + Bean CRUD/Consent/History + Brew manager), and `SettingsPage.tsx`.

## Compatibility and migration rules

1. `0002_production_auth_and_kb.sql` preserves all existing `authors`, `beans`, and `brews` rows while backfilling `title`, `summary`, `tags_json`, `context_kind`, `visibility`, `created_at`, and initial `bean_revisions`.
2. Legacy `/mcp` continues routing unauthenticated requests to the guest handler and legacy `writer_digest` credentials (where present) to the author handler until authors finish OAuth migration.
3. `read_brew(token, mode="content")` retains exact response fields for small libraries (`<= 12` Beans and `<= 16KB`) so existing guest workflows and evaluation fixtures continue passing without regression.
