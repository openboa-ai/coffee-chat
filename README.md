<!-- starter:project -->
# coffee-chat

ground for good taste
<!-- /starter:project -->

**Capture explicitly confirmed human perspective and apply it reliably across human collaboration and agent judgment.**

In Coffee Chat, a person confirms how they would describe a decision they made. A peer can then ask their agent what mattered in that situation and decide what they would like to discuss together.

## “You two should talk.”

Two experienced professionals meet through an introduction. One recognizes a project on the other's profile and wonders what happened when a decision got difficult. The other person sends a Coffee Chat invitation.

> “I faced a similar choice. What tipped the decision for you?”

The guest puts the question to their peer's AI and can follow up on the answer. The AI finds experiences in the peer's approved knowledge base that help answer each question. It can explain what the peer chose and why, or say what the peer has not shared. Hearing which consideration mattered more in that situation reveals the person's **Taste**. The guest decides what it means for **fit**, including what they would want to discuss if they worked together.

## One plugin, two skills

The public landing page on Vercel shows what a coffee chat feels like. Choose **Copy install prompt** and paste the prompt into your own Codex. Your agent installs Coffee Chat from its official plugin source. Both people install the same plugin this way. It includes two skills and a connection to the MCP server on Cloudflare Workers.

1. **Roast builds your knowledge base.** Writing is available to authors who have received private setup instructions. Roast checks your connection before asking for a story. Tell it about a decision, experience, or idea. You can offer a LinkedIn URL if it helps you remember. Review the wording and approve it as a **Bean**. Anyone with an active invitation, including a forwarded one, can read and keep the full text of every Bean you approve.
2. **Brew hosts the conversation.** Create a link in Codex and send it. The guest opens the invitation and uses its single button to copy a prompt into their own Codex. Codex offers to install the plugin if it is missing. Brew introduces you by the name you agreed to share and answers the guest's questions using your approved experiences. Guests need no account or author key. Each active link includes Beans you approve later.

Later, the author can visit **My Page** on the website to review their saved Beans and see which links they created, any optional recipient labels, and whether each link is active. This view is private and read-only. The author can deactivate or delete individual links in Codex without deleting the original Beans. An optional setting closes a link through MCP when the guest explicitly finishes.

Coffee Chat supports the same conversation in Korean and English.

[Product intent](intent.md) · [System design](docs/system-design.md) · [Implementation design](docs/implementation-design.md) · [Evaluation and skill improvement](docs/eval-and-skill-improvement.md)

[Engineering principles](docs/engineering/philosophy.md) · [Contributing](CONTRIBUTING.md) · [Repository setup](docs/starter.md) · [Security reporting](SECURITY.md)

## Run Coffee Chat

The [landing page](https://coffee-chat-zeta.vercel.app/) offers the Codex installation prompt. A guest starts by copying the prompt on the invitation page into Codex. For writing and link management, an operator provisions an author with an approved display name and sends the two keys privately. The writer key configures the author's local MCP connection. The separate viewer key opens My Page.

See [deployment and author setup](docs/run-coffee-chat.md) for the Worker, D1 and Codex commands.
