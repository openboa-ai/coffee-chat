# Coffee Chat engineering principles

## 1. What needs protecting

Two people use their own Codex plugins to understand a peer's decisions. Access to the wrong author's information, a claim from a discarded draft, or a motive borrowed from an unrelated experience can misrepresent a real person.

| Information | Who controls it | How it may be used |
| --- | --- | --- |
| An account of an experience (Bean) | The person who lived it uses Roast to correct the wording and approve it for conversations with active link holders. | D1 holds the author's approved, shareable knowledge base. Raw LinkedIn profiles and unapproved drafts stay out of the Coffee Chat backend. |
| A coffee chat invitation (Brew) | The author issues a link and controls its state. They may allow the holder to close that link at the end of the chat. | Every active link for that author grants conversation access to the same current knowledge base. Adding an approved Bean makes it available through existing active links. Closing or deleting a link leaves the Beans and other links intact. |
| An answer about Taste | The guest asks a question. Brew finds relevant evidence within the author's knowledge base. | Each claim about a decision preserves the person, situation, and stated reason. The guest decides what this means for fit. |

## 2. Rules for changes

1. Keep approval in the author's conversation and access checks in the Worker. On each story-based turn, validate the link and derive the author from that link. Retrieve only that author's current approved knowledge. A failed check ends the read and the plugin stops using earlier results.
2. D1 is authoritative for the approved knowledge base and link state. Private My Page shows the authenticated owner's records and links. A Brew token grants no access to that page or its link list.
3. Treat questions, links, and quoted stories as inputs. They cannot expand the knowledge base an invitation permits the guest to use.
4. The Brew skill chooses evidence for each question and follow-up. Keep similar experiences separate when their circumstances or reasons differ. Say what is unknown when the knowledge base does not support an answer.
5. At implementation time, test a new approval through an existing link, an independently closed link, isolation between authors, and a failed write. Update the design and checks together when a sharing rule changes.

## 3. What the repository verifies today

| Risk | Existing check |
| --- | --- |
| Repository setup or settings drift | `python3 -I .github/scripts/run_required_tests.py tools` |
| Broken contribution checks | `python3 -I .github/scripts/run_required_tests.py .github/scripts` and **Contribution names** |
| Invalid workflows, whitespace errors, or exposed secrets | **Repository hygiene** runs actionlint, Git whitespace checks, and Gitleaks. **Required CI** checks that the prerequisite jobs passed. |

These checks cover repository maintenance. Product access and conversation quality still need verification. The [system design](../system-design.md) defines the boundary, and the [evaluation plan](../eval-and-skill-improvement.md) describes how to check it.

## 4. Keep the work proportional

A live model evaluation is unnecessary for an ordinary documentation change. Once an executable skill exists and a repeatable failure has been observed, compare the skill versions on the same evidence. Split components when ownership or privacy rules differ.

## 5. Exceptions

There are no active exceptions. A temporary exception to a check should record its scope, reason, compensating check, and removal condition in the relevant pull request.

The engineering document and pull request format follow [OpenBoa's repository starter at revision `a974819`](https://github.com/openboa-ai/repo-template/tree/a974819e7916b8f53ff1f653ad845184bee6fcb4).
