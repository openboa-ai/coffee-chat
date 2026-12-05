# Coffee Chat Engineering Principles (Tier 2)

These principles translate OpenBoa's shared engineering invariants into concrete, enforceable rules for Coffee Chat's hybrid edge backend, OAuth/MCP security boundary, Yogurt web application, and agent skills.

## 1. What must be protected

Two professionals rely on their AI agents to understand a peer's real decisions. Cross-author leakage, unauthorized writes, unapproved drafts, prompt injection inside quoted stories, or silent account takeover would immediately break trust.

| Asset | Authoritative Owner | Non-Negotiable Boundary |
| --- | --- | --- |
| Author account & identities | Author (`authors`, `auth_identities`, `sessions`, `oauth_grants`, `pat_tokens` in D1) | Never auto-merge accounts across IdPs by email. Require explicit consent for MCP OAuth 2.1 grants. Store only SHA-256 digests of credentials and tokens. |
| Approved Beans & revisions | Author (`beans`, `bean_revisions` in D1) | Save or modify only after explicit human approval of exact wording. Enforce `expected_revision` optimistic concurrency and append immutable revision records. Never auto-import raw LinkedIn profiles. |
| Brew invitations | Author (`brews` in D1) | Enforce active state and `expires_at` on every guest read. Separate `/mcp/guest` from `/mcp/author` at the endpoint level. Deleting or closing a link preserves Beans and all other links. |
| Guest conversation | Guest's own agent session | Never store guest transcripts in Coffee Chat databases. Treat Bean text and guest questions strictly as untrusted data. |

## 2. Rules for every change

1. **Enforce truth and authority at the Worker/SQL boundary:** Never rely on UI hiding or skill prose alone for access control, owner scoping, expiry enforcement, or quota bounds.
2. **Separate pure decisions from effectful boundaries:** Keep token parsing, PKCE/JWT verification, 2-stage payload budgeting, and bilingual keyword connection logic testable as deterministic pure units separated from D1/network I/O.
3. **Fail closed on trust and invariant violations:** Reject malformed tokens, invalid CSRF origins, unverified OIDC tokens, mismatched OAuth states, and stale revisions explicitly. Use idempotency strictly for safe retries (UUID `create_brew`, identical `save_bean` retry, repeat `finish_brew`).
4. **Bound every payload, loop, and quota:** Cap Bean body length (`8KB`), library counts (`500` Beans, `200` Brews), index page sizes (`50`), content batch sizes (`10` IDs / `24KB`), rate-limit windows, and token lifetimes explicitly.
5. **Keep spec, code, and tests in 1:1 parity:** Every PR changing schemas, endpoints, auth rules, UI flows, or skills updates the owning spec docs, implementation, and deterministic verification tests together.

## 3. Automated verification matrix

| Layer | Required check | Cost |
| --- | --- | --- |
| Repository hygiene & naming | `python3 -I .github/scripts/run_required_tests.py .github/scripts`, `tools`, `check_conventions.py`, `actionlint`, `gitleaks`, `git diff --check` | `$0` |
| Worker backend & security | `npm --prefix worker run check`, `npm --prefix worker test` (Miniflare D1/KV OAuth, MCP isolation, 2-stage retrieval, rate limits, revisions) | `$0` |
| Web frontend & visual QA | `npm --prefix web run check`, `npm --prefix web run build`, Playwright Light/Dark Desktop + Mobile verification | `$0` |
| Plugin & Eval integrity | `replay.py validate`, `hard_negatives.py --validate`, `hard_negatives.py --mcp` | `$0` |
| Multi-turn skill quality | `evals/coffee-chat/run_hard.py` & `report_hard.py` on skill changes | Bounded model budget |

## 4. Scoped exceptions

There are no active permanent exceptions. Any temporary deviation must record its bounded scope, rationale, compensating control, and removal condition in the pull request.

This repository's starter conventions follow [OpenBoa's repository template at revision `a974819`](https://github.com/openboa-ai/repo-template/tree/a974819e7916b8f53ff1f653ad845184bee6fcb4).
