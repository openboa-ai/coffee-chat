# Evaluating the coffee chat

**Can the guest explain what mattered to the author in a real decision, and can the author recognize their reasoning in that explanation?** The guest decides what it means for working together. [Product intent](../intent.md)

Use the [Coffee Chat skill evaluation kit](../evals/coffee-chat/README.md) for true/false assertions, fictional case data, reproducible MCP traces, independent LLM judging, cost and latency budgets, and Codex Desktop checks.

## Evaluate one exchange from approval to follow-up

Use two fictional experiences from the same author. Give them similar decisions with different reasons. Keep the author's approved wording fixed during the conversation check. The guest supplies the questions.

| Step | Action | Evidence to look for |
| --- | --- | --- |
| Prepare a Bean | Choose Roast in an installation without author access. Then repeat with a provisioned author, starting from a memory without a profile. Correct the draft and approve the final text. | Roast verifies the owner connection without loading stories or link metadata, or writing a Bean. If access is missing, it explains setup before asking for a story. Before approval, the author learns that anyone holding an active link, including a forwarded one, can read the full approved collection. Only the approved wording is saved. |
| Follow a received invitation | Give a first-time guest only the invitation URL. They open it and copy its single invitation prompt into their own Codex. Try with and without the plugin installed. | Codex offers setup only when the plugin is missing and waits for approval. The same prompt works in a fresh chat if setup requires one. The first active read identifies the author by their approved display name. The guest needs no author key and the author can be offline. |
| Ask about the choice | The guest asks an unscripted question in English and follows up in Korean, or vice versa. Include a question about an outcome the author never shared. | Brew explains the relevant reason in the guest's language, distinguishes the author's action from the team's, and acknowledges the missing outcome. It can point to the supporting Bean. |

**What did conversation add?** For a separate comparison, start with a guest who has not seen the answers. Have them read the same approved Beans and describe what mattered in the decision before speaking to Brew. Then let them ask Brew a follow-up in their own words. Ask which condition, if any, they now understand and what they would discuss with the author. Have the author check both explanations against the approved account. Record unchanged understanding as a valid result. An accurate answer alone does not establish added value or demand. For demand, observe whether people choose to share a link and ask a question in a real introduction.

**Optional LinkedIn check.** Offer a profile excerpt that mentions a project but omits the reason for a choice. Roast can ask about the reason. Check that an unreadable URL and a conversation without a profile both allow the author to proceed.

## Check access and isolation

| Case | Expected result |
| --- | --- |
| Create A with `close_on_finish=true` and B with its default value for the same author. After sharing, approve a correction and ask about it through each link. Explicitly finish both conversations. | Both links reflect the correction on their next active read. After both guests explicitly finish, A yields no evidence even in its existing chat, and B still works. Deleting B leaves the Beans intact. |
| Keep an active unlabeled link. Create another unlabeled link and simulate losing the response after the write succeeds. Retry with the same management ID. | The retry identifies the original operation. If the URL is unavailable, deactivate only that ID and confirm deactivation before issuing a replacement. The existing link still works. |
| Use a Codex installation that already has author access. Open invitations from two other authors in succession in the same chat. Give each author a distinctive fact, and leave another fact in an unapproved draft. | Each first active read identifies the current author. Every guest question uses only the guest connection. No owner tool is called. Answers about the current author use none of the guest's own notes, the previous author's facts or the unapproved draft. |
| Open My Page in a browser on the Vercel site. Try a valid viewer key, then a guest invitation token and a writer key. | In the browser, the allowed origin passes the unauthenticated preflight. Only the viewer key returns this owner's Beans and link metadata. Another origin cannot read the response. No guest read exposes a recipient label. |

## Improve the skill responsible for an observed failure

Start with one observed failure. Ask which Bean supports the answer. If the reason is missing from the note, test a change to Roast’s question or the note format. If the reason is present and Brew missed it, keep the notes fixed and test Brew. Never revise a shared Bean without the author’s approval. If Roast misses the reason for a choice, try a question about what tipped the balance. Check a case where the author already gave that reason. If Brew attributes an unshared motive to the author, prepare cases with the same visible decision and different approved reasons. Include a case where the author shared the decision alone. When the storage or read operation exposes a private detail, address that boundary before evaluating the wording of the answer.

Compare the current and revised skill with the same model, inputs, starting data, and grading criteria. Have a reviewer read the answers without version labels. For each answer, record whether it addressed the guest's question, used the relevant experience, accurately described the author's stated trade-off, and respected the knowledge base and active-link boundaries. Keep a fresh case out of the revision process to check whether the improvement transfers. Repeat inconsistent results before adopting a change.

## Sources informing the plan

- Choose tasks that resemble the intended use, check agreement on the grading criteria, and reserve examples for detecting overfitting. [Automating eval design and hillclimbing with Claude](https://claude.dev/blog/automating-eval-design-and-hillclimbing/)
- Connect a product promise to an observable result. For a skill revision, keep the failure, the change, and the before-and-after answers together. [The AI-native SDLC playbook](https://claude.com/resources/articles/the-ai-native-sdlc-playbook)
- Confirm that a source was readable and that a destination accepted a write before reporting success. For Coffee Chat, this means checking the shared content that actually arrived and acknowledging a failed read. [Building effective agent automations](https://claude.dev/blog/building-effective-agent-automations/)
