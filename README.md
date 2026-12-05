<!-- starter:project -->
# coffee-chat

ground for good taste
<!-- /starter:project -->

**Capture explicitly confirmed human perspective and apply it reliably across human collaboration and agent judgment.**

In Coffee Chat, an author confirms how they describe a real work decision, shares a live invitation, and lets a peer ask their own AI agent follow-up questions grounded strictly in that approved knowledge base.

> **AI Agent Entrypoint:** If a user sent you this repository to install Coffee Chat or open an invitation, follow **[START.md](START.md)** step by step.

## “You two should talk.”

Two experienced professionals meet through an introduction. One recognizes a project on the other's profile and wonders what happened when a decision got difficult. The other person sends a Coffee Chat invitation.

> “I faced a similar choice. What tipped the decision for you?”

The guest puts the question to their own AI agent and follows up naturally in Korean or English. The agent reads the peer's live approved knowledge base of **Beans** via MCP, explains what the author prioritized and why, and identifies what the author has not shared. Hearing which condition tipped the choice reveals the person's **Taste**. The guest forms their own judgment of **Fit** and leaves knowing what they want to discuss directly.

## Ultra-simple entry, full control

1. **One-line install & two-line invitation prompts.** Copy a short prompt pointing to this repository (`START.md`), and your agent handles installation and routing cleanly across **OpenAI Codex** (Desktop & CLI), **Claude Code**, **Cursor**, and standard MCP clients.
2. **Self-service author sign-in & MCP OAuth 2.1.** Sign in at [coffee-chat.openboa.workers.dev](https://coffee-chat.openboa.workers.dev) with **LinkedIn (OIDC)**, **GitHub**, or **Google (OIDC)**, confirm your guest-visible display name, and connect your agent via standard MCP OAuth 2.1 (with scoped Personal Access Tokens available for headless setups).
3. **Roast builds your versioned knowledge base.** Write and revise **Beans** via Roast in your agent or directly in **My Page**. Every save requires explicit confirmation of the exact wording and sharing scope. Inspect revision history, archive Beans, or permanently delete them anytime.
4. **Brew hosts live, isolated conversations.** Create links with optional private recipient labels, guest greetings, expiry dates, and `close_on_finish`. Guests need no account or key. `read_brew` uses a fast single-call path for small libraries and automatically switches to 2-stage index-and-fetch retrieval as your knowledge base grows.

[Agent Entrypoint (START.md)](START.md) · [Product Intent](intent.md) · [Production Spec](docs/SPEC.md) · [Security Architecture](docs/security.md)

[System Design](docs/system-design.md) · [Implementation Design](docs/implementation-design.md) · [Run & Deploy](docs/run-coffee-chat.md) · [Evaluation Plan](docs/eval-and-skill-improvement.md)

[Engineering Principles](docs/engineering/philosophy.md) · [Contributing](CONTRIBUTING.md) · [Repository Setup](docs/starter.md) · [Security Reporting](SECURITY.md)

## Skill evaluation

The [evaluation kit](evals/coffee-chat/README.md) pairs deterministic MCP trace checks and Hard Negative controls with multi-turn Hard cases testing grounding, role isolation, prompt-injection defense, consent precision, optimistic concurrency, 2-stage retrieval, and link lifecycle management.

![Coffee Chat skill evaluation progress](evals/coffee-chat/progress.svg)

[Evaluation guide and commands](evals/coffee-chat/README.md) · [Baseline evidence](evals/coffee-chat/results/000-baseline.json) · [Attempt history](evals/coffee-chat/results/)
