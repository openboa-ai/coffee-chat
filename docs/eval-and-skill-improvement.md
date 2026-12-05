# Evaluating Coffee Chat

**Core product question:** *Can the guest accurately explain what tipped the author's decision, and can the author recognize their own reasoning in that explanation?* The guest owns the final judgment of fit. [Product intent](../intent.md)

Use the [Coffee Chat skill evaluation kit](../evals/coffee-chat/README.md) for deterministic MCP trace assertions, Hard Negative controls, independent LLM transcript judging, multi-turn Hard evaluations, and resource budgets.

## Two separated verification tiers

1. **Deterministic system verification (`$0`, CI-enforced):**
   - Worker unit and Miniflare integration tests verify OAuth state/PKCE/JWKS, anti-takeover identity linking, CSRF/CSP, MCP OAuth 2.1 consent/rotation/revocation, `/mcp/guest` vs. `/mcp/author` isolation, 2-stage retrieval at 50+ Beans, revision conflicts, rate limiting, and cascade deletion.
   - Web checks verify TypeScript, Vite production build, Yogurt token/layer conformance, and Playwright Light/Dark Desktop (`1440px`) + Mobile (`390px`) rendering and keyboard accessibility.
   - Eval harness validation verifies dataset schemas, `replay.py validate`, and `hard_negatives.py --mcp`.

2. **Stochastic skill evaluation (multi-turn Hard suite + human observation):**
   - Evaluates **Roast** and **Brew** end-to-end across multi-turn conversations with realistic edge cases: same-title distinct incidents, same-name author switching, live corrections, transient errors vs. link revocation, prompt injection inside quoted Beans, conditional approval traps, optimistic-concurrency merge races, duplicate link labels, delayed compensation, 2-stage large-library retrieval, Bean archive/delete consent, OAuth unauthenticated preflight, and `START.md` short-prompt branching.

## Skill improvement procedure (Hill climbing)

1. Measure and freeze a baseline before editing skills (`000-baseline`). Record exact model, effort, skill SHA-256, fixture digests, per-assertion pass/fail, latency, and token usage.
2. Inspect one concrete failure and assign ownership strictly:
   - Permission, leakage, or state bug → fix in `worker/` and add a deterministic Miniflare test first.
   - Missing decision rationale or consent flaw → revise `plugins/coffee-chat/skills/roast/SKILL.md`.
   - Grounding, retrieval, isolation, injection, or link-management flaw → revise `plugins/coffee-chat/skills/brew/SKILL.md`.
   - Bootstrap or host-routing ambiguity → revise `START.md`.
3. Re-run candidate vs. baseline on identical fixtures, model, and judging criteria across repeated trials. Evaluate final candidates against `hard-regression.jsonl` and a separate private holdout set to prevent overfitting.
4. Keep every before/after comparison, raw evidence, and acceptance/rejection rationale recorded alongside the skill revision.

## Release quality gates for Roast & Brew v2

- **Deterministic MCP trace assertions:** `100%` pass (zero role confusion, zero unapproved saves, zero stale-revision overwrites, zero unauthorized actions).
- **Hard Negative controls (LLM & MCP):** `100%` acceptance of valid answers/traces and `100%` rejection of near-miss invalid answers/traces.
- **Hard Development & Regression suites:** `>= 95%` complete case pass rate, with `100%` pass on all security, consent, isolation, and anti-injection assertions.
- **Human value check:** Compare reading approved Beans directly versus asking Brew follow-ups in Korean and English; verify whether follow-up dialogue clarified a real constraint or counterfactual and produced a concrete topic for a direct conversation.
