# Run & Deploy Coffee Chat

## Prerequisites

- Node.js 22+ and npm
- Python 3.11+ (for repository checks and skill evals)
- Cloudflare account with Workers and D1 (`coffee-chat-db`) configured
- OAuth app credentials for LinkedIn (OpenID Connect), GitHub (OAuth App), and Google (OAuth 2.0 Web Client)

## Local development

```sh
# 1. Install dependencies
npm --prefix worker ci
npm --prefix web ci

# 2. Apply local D1 migrations
npm --prefix worker run db:migrate:local

# 3. Build web assets into web/dist (served by Worker Static Assets) or run Vite dev server
npm --prefix web run build
npm --prefix worker run dev
```

## Verification commands

```sh
# Repository starter checks
python3 -I .github/scripts/run_required_tests.py .github/scripts
python3 -I .github/scripts/run_required_tests.py tools

# Worker typecheck + Miniflare D1/OAuth/MCP test suite
npm --prefix worker run check
npm --prefix worker test

# Web typecheck, unit tests, and production build
npm --prefix web run check
npm --prefix web run test:unit
npm --prefix web run build

# Eval dataset & deterministic MCP negative checks
python3 evals/coffee-chat/replay.py validate
python3 evals/coffee-chat/hard_negatives.py --validate
python3 evals/coffee-chat/hard_negatives.py --mcp
python3 -m unittest evals/coffee-chat/test_eval_harness.py -v
```

## OAuth provider setup (Production cutover checklist)

Register the exact production redirect URIs on your active canonical domain (`https://coffee-chat.openboa.workers.dev`, or your custom domain such as `https://coffee-chat.openboa.ai` when attached to Cloudflare DNS):

| Provider | Console setup | Redirect URI | Required Wrangler secrets |
| --- | --- | --- | --- |
| **LinkedIn** | Enable product **Sign In with LinkedIn using OpenID Connect** (scopes: `openid`, `profile`, `email`) | `https://coffee-chat.openboa.workers.dev/oauth/linkedin/callback` | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` |
| **GitHub** | Create OAuth App (scopes: `read:user`, `user:email`) | `https://coffee-chat.openboa.workers.dev/oauth/github/callback` | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| **Google** | Create OAuth 2.0 Web Client (scopes: `openid`, `profile`, `email`) | `https://coffee-chat.openboa.workers.dev/oauth/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

Also set a 32-byte random signing secret for OAuth transaction cookies:
```sh
cd worker
npx wrangler secret put OAUTH_TX_SECRET
npx wrangler secret put LINKEDIN_CLIENT_ID
npx wrangler secret put LINKEDIN_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

## Production deploy

```sh
# 1. Build static web bundle into worker static assets
npm --prefix web run build

# 2. Typecheck and run deterministic tests
npm --prefix worker run check
npm --prefix worker test

# 3. Apply D1 migrations remotely and deploy Worker + Static Assets
cd worker
npx wrangler d1 migrations apply coffee-chat-db --remote
npm run deploy
```

## Connect an AI agent

- **Short install prompt (1 line):** Paste `Read https://github.com/openboa-ai/coffee-chat and set up Coffee Chat in my agent.` into Codex, Claude Code, Cursor, or another MCP-compatible agent.
- **Direct Codex CLI setup:**
  ```sh
  codex plugin marketplace add openboa-ai/coffee-chat
  codex plugin add coffee-chat@openboa
  codex mcp add coffee_chat_owner --url https://coffee-chat.openboa.workers.dev/mcp/author
  codex mcp login coffee_chat_owner
  ```
- **Headless / PAT fallback:** Create a scoped Personal Access Token under `https://coffee-chat.openboa.workers.dev/me/settings` and pass it via `--bearer-token-env-var COFFEE_CHAT_AUTHOR_TOKEN`.

## Legacy operator provisioning (deprecated fallback)

For offline testing or legacy environments only, `worker/scripts/provision.mjs` remains available to provision a local disposable author record directly in D1. Production authors should onboard via LinkedIn, GitHub, or Google OAuth.
