# Coffee Chat product intent

**Capture explicitly confirmed human perspective and apply it reliably across human collaboration and agent judgment.**

For a coffee chat, the author confirms their account, the agent uses it to answer a peer’s question, and the peer decides what it means for working together.

**Status.** The product intent is agreed. User demand and the value of an AI conversation still need validation.

## The problem in one sentence

**When two experienced professionals consider working together, their profiles alone reveal little about what each prioritized in a difficult decision or why.**

## Who it serves

Two people connect through an introduction or a shared professional interest. They have read each other's profile or seen each other's work. One recognizes a dilemma from their own experience and wants to ask, “I had to make a similar call. What tipped the decision for you?” Either person can ask or share.

**Taste** is what a person prioritized when two things genuinely mattered, and what in their experience shaped the choice. **Fit** is each person's judgment about where they might work well together and what they would want to discuss first. Two people can make different choices and still want to collaborate.

## Needs, obstacles, and product response

| Need | What gets in the way | How Coffee Chat helps |
| --- | --- | --- |
| The guest wants to understand a peer's decision in light of a dilemma they know firsthand. | The same outcome can have several explanations. A profile rarely covers the detail the guest cares about, and a new question often arises only after the first answer. | The guest asks in their own words and follows up. The peer's AI explains the situation, choice, and reason using evidence relevant to each question from the author's current approved knowledge base. It identifies questions only the peer can answer. |
| The person sharing wants their reasoning to come through in their own words, even when they are away. | A line about an achievement leaves little room for what gave them pause or what the decision cost. Preparing a fresh account for each introduction takes effort and can leave out something the guest wants to ask about. | They build a reusable knowledge base of career facts, experiences, and thinking. They approve what their AI may use in coffee chats, then send a link whenever they want to talk. |
| Both people want to decide what working together might feel like. | Broad statements such as “speed and quality both matter” say little about how either person acted under pressure. | Each person can compare an actual decision with their own experience, decide what they want to ask next, and share a story in return if they choose. Each keeps their own judgment of fit. |

## The promised experience

- **Discover and install.** The public Vercel landing page shows a short example of the service and a **Copy install prompt** action. The user pastes the prompt into their own Codex, where their agent installs the plugin from the official source. One install delivers both skills.
- **Build a shareable knowledge base with Roast in Codex.** Writing requires a privately provisioned author connection. Roast checks that connection before asking about an experience. If it is missing, Roast explains how to complete the private setup. Once connected, the author can start with a memory, a decision, or a thought. An optional LinkedIn URL or excerpt can suggest a starting point. The author's own account supplies the reason.
- **Approve what other people can read.** Roast shows the exact wording and invites corrections. It explains that anyone holding an active invitation, including a forwarded one, can read and keep every approved note in full. This applies to links already sent and ones created later. Only after approval does Roast save the note as a **Bean** in D1. Raw profiles and abandoned drafts stay out of the Coffee Chat database.
- **Send a Brew link from Codex.** The author creates a link and sends it. The guest starts from that invitation and copies one prompt into their own Codex. Codex offers to install Coffee Chat if the plugin is missing. No author key is required. Brew introduces the author by their approved public name. For each question and follow-up it reads that author's current approved notes, explains the relevant experience and acknowledges anything the author has not shared.
- **Leave with a judgment of your own.** The guest can describe a priority that mattered to the person, identify something worth discussing together, or say what they still need to hear directly. To share in return, the guest can create a separate Brew with the same flow. The service must support the full exchange in Korean and English.

The website also offers a private, read-only **My Page**. An author can review their saved, approved stories and the Brew links they created, including optional recipient labels and each link's active or inactive state. A guest invitation does not open the author's page. Authors manage links in Codex. They may deactivate or delete one independently, or allow the guest's explicit finish to deactivate it through MCP. Closing a link blocks future reads through that invitation. The knowledge base, other invitations and text already received by a guest stay unchanged.

An optional LinkedIn detail can suggest a question. The author's account supplies the reason for their choice. Each revision improves the wording of that person's story. Model training, personality inference, people discovery, and fit scores fall outside the first release.

## Evidence and open questions

In a series of one-on-one coffee chats with senior developers, a question about engineering priorities prompted an account of pausing product development to address technical debt. In a separate firsthand account, two people discussed their experiences and found common ground in their approach to work before there was an open role. These accounts show that such conversations take place. Their frequency and people's willingness to hold one with a peer's AI remain open questions. [Ohouse senior developer coffee chat FAQ](https://www.bucketplace.com/post/2022-08-31-%EC%98%A4%EB%8A%98%EC%9D%98%EC%A7%91-%EC%8B%9C%EB%8B%88%EC%96%B4-%EA%B0%9C%EB%B0%9C%EC%9E%90-%EC%BB%A4%ED%94%BC%EC%B1%97-faq/) · [A founder's account of a Disquiet coffee chat](https://disquiet.io/articles/Q0s3kE)

Our hypothesis is that a skill which finds the right evidence for a guest's question in a peer's knowledge base helps the guest understand the reasoning behind a decision. It depends on someone wanting to use their AI for a real introduction and the guest wanting to ask it their own questions.

## How we will recognize value

| Question | What to observe |
| --- | --- |
| Did the guest understand the peer more accurately? | Ask what the peer prioritized and why, before and after the conversation, using whatever introduction the guest started with. The peer can check whether the guest's new explanation reflects their reasoning in that situation. Generalizing one incident into a personality trait counts as an error. |
| Did that understanding help the guest form their own view of fit? | Ask what they would want to agree on before working together and which experience prompted the thought. Record unanswered questions and different conclusions. |
| What did conversation add? | Compare reading the same approved material with asking the AI questions about it. Look for a condition or reason the guest came to understand through a follow-up. Equivalent understanding leaves the additional value of the AI exchange unproven. |
| Would both people use it? | Observe whether someone voluntarily sends the link in a real introduction and whether the guest asks an unscripted question. Distinguish installation friction from a preference for talking directly with the person. |

The intended outcome is that a guest can say, **“I understand why this person made that choice, and I know what I would want to discuss if we worked together.”**

[System design](docs/system-design.md) · [Evaluation plan](docs/eval-and-skill-improvement.md)
