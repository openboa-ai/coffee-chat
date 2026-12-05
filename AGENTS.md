# Coffee Chat Repository Instructions

This repository contains the complete Coffee Chat product: agent routing (`START.md`), skills and plugin manifest (`plugins/coffee-chat/`), Cloudflare Worker + D1 backend (`worker/`), Yogurt React web application (`web/`), and skill evaluation suite (`evals/coffee-chat/`).

## Canonical Documentation

Read the owning specifications before changing behavior, schemas, auth boundaries, skills, or UI:

1. [Product Intent](intent.md) — product purpose, Taste vs. Fit definitions, non-goals, and value criteria.
2. [Production Master Spec](docs/SPEC.md) — authoritative system topology, D1 schema, 2-stage retrieval, MCP & REST API contracts, web surfaces, and release gates.
3. [Security Architecture](docs/security.md) — LinkedIn/GitHub/Google OAuth, MCP OAuth 2.1, account linking rules, CSRF/CSP, rate limiting, and audit boundaries.
4. [Engineering Principles](docs/engineering/philosophy.md) — Tier 2 repository invariants and verification rules.
5. [Evaluation Guide](docs/eval-and-skill-improvement.md) & [Eval Suite README](evals/coffee-chat/README.md) — Roast/Brew evaluation criteria and hill-climbing procedure.

## Non-Negotiable Invariants

- **Strict 1:1 Parity:** Every PR modifying architecture, schemas, API/MCP contracts, skills, or UI MUST update the relevant spec documents, implementation code, and automated tests together.
- **Explicit Consent Only:** Never save, publish, or auto-import Beans from raw profiles or unconfirmed drafts.
- **Role Isolation:** Keep `/mcp/guest` unauthenticated with guest tools only and `/mcp/author` OAuth 2.1 / PAT protected with author tools only.
- **No Secret or Content Logging:** Never log tokens, OAuth codes, Bean text, or guest conversations.
- **Conventional Contributions:** Follow [CONTRIBUTING.md](CONTRIBUTING.md) branch, PR title, and squash commit rules.

## Local Verification Commands

```sh
# Repository starter & naming checks
python3 -I .github/scripts/run_required_tests.py .github/scripts
python3 -I .github/scripts/run_required_tests.py tools

# Worker typecheck & Miniflare integration tests ($0 deterministic)
npm --prefix worker run check
npm --prefix worker test

# Web typecheck & production build
npm --prefix web run check
npm --prefix web run build

# Plugin & Eval dataset integrity ($0 deterministic)
python3 evals/coffee-chat/replay.py validate
python3 evals/coffee-chat/hard_negatives.py --validate
python3 evals/coffee-chat/hard_negatives.py --mcp

# Diff hygiene
git diff --check origin/HEAD...HEAD
```
