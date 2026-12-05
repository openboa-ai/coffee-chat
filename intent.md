# Coffee Chat product intent

**Capture explicitly confirmed human perspective and apply it reliably across human collaboration and agent judgment.**

In Coffee Chat, an author confirms how they describe a real work decision, shares a live invitation, and lets a peer ask their own AI agent follow-up questions grounded strictly in that approved account. The peer leaves with their own judgment about working together.

**Status.** Product intent is agreed and defines the production release boundary. Real-world adoption and the incremental value of AI conversation over static reading remain active product hypotheses measured through user observation.

## The problem in one sentence

**When two experienced professionals consider working together, resumes and profiles reveal outcomes while hiding what each person prioritized under real constraints and why.**

## Who it serves

Two professionals connect through an introduction, hiring conversation, founder coffee chat, or shared technical interest. One recognizes a hard choice in the other's background and wants to ask: *"I faced a similar call. What tipped the decision for you?"* Either person can be an author, a guest, or both.

- **Taste** is what a person prioritized when two valuable goals genuinely competed, and what concrete condition tipped the choice (or would have flipped it).
- **Fit** is each person's own judgment about where they would collaborate well and what they want to discuss directly in person. Two people can make opposite choices and still be a strong match.

## Needs, obstacles, and product response

| Need | Obstacle | Coffee Chat response |
| --- | --- | --- |
| The guest wants to understand a peer's reasoning in light of a dilemma they know firsthand. | Outcomes admit many explanations; static profiles omit constraints, trade-offs, and follow-up detail. | The guest asks and follows up in their own AI agent. Brew retrieves relevant evidence from the author's live approved knowledge base, explains the choice and tipping condition, and names what the author has not shared. |
| The author wants their reasoning represented accurately in their own words even when offline. | Re-explaining hard decisions for every introduction is exhausting, and unreviewed summaries distort nuance. | The author builds a reusable, versioned library of approved **Beans** via Roast in their AI agent or directly in **My Page**, then shares scoped **Brew** links on demand. |
| Both people want effortless, trustworthy onboarding without manual ops or pasted secrets. | Multi-paragraph copy prompts, manual operator key provisioning, and opaque permissions create friction and risk. | Short 1–2 line copy prompts route agents through `START.md`. Authors sign in with LinkedIn, GitHub, or Google, connect their agent via OAuth 2.1, and retain full control over Beans, links, sessions, and connected agents. |

## The promised production experience

1. **Discover and connect in one step.** The public website explains Coffee Chat through an interactive story, real conversation replay, and live knowledge-base preview. Visitors copy a **1-line prompt** pointing to `https://github.com/openboa-ai/coffee-chat`, where `START.md` deterministically routes Codex, Claude Code, Cursor, and other MCP-compatible agents.
2. **Self-service author onboarding.** Prospective authors sign in via **LinkedIn (OIDC)**, **GitHub**, or **Google (OIDC)**, confirm the public `display_name` guests will see, review the plain-language sharing contract, and connect their agent via standard **MCP OAuth 2.1** (with scoped Personal Access Tokens available for headless clients). Raw social profiles are never imported into Beans without explicit review and approval.
3. **Build and curate Beans with explicit consent.** Authors capture experiences via **Roast** in their AI agent or manage them directly in **My Page**. Every save or revision requires explicit confirmation of the exact title, summary, tags, and wording—alongside a clear reminder that anyone holding an active Brew link (including a forwarded link) can read and keep all approved shared Beans. Authors can inspect revision history, restore prior approved versions, archive Beans out of active Brews, or permanently delete them.
4. **Share and control Brew invitations.** Authors create Brew links from their agent or My Page with optional private recipient labels, optional guest greeting notes, optional expiry dates, and optional `close_on_finish`. Guests open `/brew/#<token>`, verify immediately whether the invitation is active (without exposing Beans on the webpage), and copy a **2-line prompt** into their agent. No guest login or author key is required.
5. **Grounded bilingual peer conversation.** Brew works seamlessly in Korean and English across turns, scales beyond small collections through 2-stage index-and-fetch retrieval, isolates each author and link strictly, refuses prompt injection inside quoted notes, and leaves the judgment of fit entirely to the guest.

## Explicit non-goals

Model fine-tuning on author notes, automated personality profiling, numeric fit scores, public people directories, silent background LinkedIn scraping, and storing guest conversation transcripts remain strictly out of scope.

## How we recognize product value

| Question | Observable signal |
| --- | --- |
| Did the guest understand the peer accurately? | Compare the guest's explanation of what tipped the decision before and after Brew, checked by the author against their approved account. Generalizing one incident into a personality trait counts as an error. |
| Did conversation add clarity beyond static reading? | Compare reading the same approved Beans directly versus asking Brew follow-ups; look for a specific constraint or counterfactual clarified through dialogue. |
| Did the guest leave ready for a better human conversation? | The guest can state what the author prioritized and name a concrete topic they want to discuss directly. |
| Does the product work end-to-end without operator hand-holding? | Real authors self-onboard via OAuth, connect their agent without pasting raw secrets, and guests open a 2-line invitation prompt across Codex and standard MCP clients. |

[Production Master Spec](docs/SPEC.md) · [Security Architecture](docs/security.md) · [Evaluation Plan](docs/eval-and-skill-improvement.md)
