# Review investigator: an agent that looks into what the app is unsure about, and the eval that decides whether it is worth it

Status: needs-triage

Written 2026-12-08 as a handoff, so work can continue in another session. The plan is a proposal: the person asked to focus on the agentic workflow and evals, and has not yet approved the details below. Nothing here is built.

## Start here

1. Check the working tree. Ticket 24's UI work was finished but **uncommitted** on branch `ticket/24-smaller-demo-queue-chat-space` when this was written. Get it reviewed, committed and merged before branching for this work, and do not edit the same tree from two sessions at once.
2. Read `CONTEXT.md`, ADRs 0001 to 0003, and `evals/README.md`.
3. Agree on the open questions at the end of this file.
4. Start with step 1 (the eval). It needs no model calls.

Working rules the person has set:

- No paid API calls (live evals, repro scripts) without an explicit go-ahead and a cost estimate first. `--oracle`, tests, typecheck, rescoring saved runs and `pnpm personal:scorecard` are free.
- One branch per ticket. Stop for review before committing. After approval, fast-forward merge to `main` and push; no PRs.
- Chat replies in Traditional Chinese; repository files in English.
- Build log and eval history entries as `CLAUDE.md` says. No real email content, shop names, personal data or keys in the repository: only counts.
- Leave the local change in `.claude/settings.json` out of commits.

## Why

### What exists today

| Part | How it works | Agentic? |
|---|---|---|
| Extraction (`src/adapters/anthropic-llm-client.ts`) | One model call per email with structured output. It sees that email only: no other emails, no tracked Orders. When it has to guess it sets `unsure`, and the email waits in the Review queue. | No |
| Linking (`src/core/linking.ts`) | Fixed rules. A short order number from the same shop links automatically when exactly one Order fits. Otherwise `suggestOrder` scores same shop 2, same carrier 2, no Parcel yet 1, and suggests only a clear winner. | No |
| Q&A (`src/adapters/anthropic-qa-agent.ts`) | A tool loop of at most 8 turns with two read-only tools, `list_orders` and `get_order`. The core grounds the answer. | Yes, but simple |

### What the evals say

- The synthetic suites no longer separate anything. Ingestion (66 emails) is at 100% on Opus, Sonnet and Haiku; Q&A (27 questions) is at 100% in every category, in-process and over MCP.
- The weaknesses show on the real mailbox. `pnpm personal:scorecard` on 2026-12-08, 245 facts:

| Review queue items | Decisions | Reading |
|---|---|---|
| Unsure, guessed `handoff` | 2 tracked | The guess was right; over-cautious |
| Unsure, guessed `order_confirmation` | 2 tracked | The guess was right; over-cautious |
| Unsure, guessed `other` (9) | 3 attached to an Order; 6 removed (2 not interested, 1 after-sales, 1 duplicate, 1 not an order, 1 no reason) | 3 of 9 were about an Order after all |
| Unmatched parcels (5) | 4 attached; 1 removed as not mine | 4 of 5 belonged to a tracked Order |
| Cancelled or refunded (1) | 1 partial | One email cannot tell partial from full |

That is **19 decisions by the person, which are ready-made labels**. Another 170 emails were called noise with confidence; no decision covers them, so a missed Order among them is invisible.

Many of these cases look like missing context rather than bad reading: the answer may lie in another email or in a tracked Order the extractor never sees. That is the hypothesis to test, not a finding.

## What to build

When an item reaches the Review queue because the app is unsure, or because no Order explains a Parcel, an investigator looks into it before the person does:

1. It looks up tracked Orders, other emails from the same shop, and the emails involved, through read-only tools.
2. It proposes one decision with its evidence, for example "belongs to this Order: same shop, and the dates fit".
3. When the evidence is not enough it says so and proposes nothing.

**The person still decides.** The investigator never attaches, tracks or removes anything.

### Proposed output

Structured, and checked by the core:

- `proposal`: `attach` (with a merchant order number), `track`, `remove` (with a reason from the fixed list), `partial`, or `cannot_tell`.
- `evidence`: a short list. Each entry names its source (a message id or an order number the tools returned) and the claim it supports.
- The core drops a proposal that names an Order that is not tracked, evidence from a source the run never read, or an action that item does not allow, as `groundAnswer` does for Q&A.

### Proposed tools (all read-only)

| Tool | Returns | Note |
|---|---|---|
| `list_orders`, `get_order` | Tracked Orders | Exist already in `src/core/qa.ts` |
| `find_related_emails` | Stored facts matching a shop, carrier, order number or date range | Over stored facts first. `GmailMailSource` can only list by its fixed query and get by id, so free Gmail search would be a new capability with a wider privacy surface |
| `read_email` | One email's text, by message id | Only ids that are in stored facts. Needed because an unsure `other` fact keeps only the shop name and order number |

### Guardrails

- A turn limit, a cost limit per item and per run. Reaching either means `cannot_tell`.
- Email text is untrusted data. Unlike the Q&A agent, this one reads email bodies, so it is more exposed to prompt injection. No write tools, and the injection cases below are required, not optional.
- Pickup codes, PINs and tokens must not reach evidence or stored output. Sanitise as extraction does.
- A trace of every run: tool calls, inputs, turns, tokens, cost, stop reason. Traces of real mail stay on the machine and git-ignored.

## Steps

| Step | Work | API cost |
|---|---|---|
| 1. Build the eval | Turn the 19 decisions into local cases; add harder invented cases; scoring and an `--oracle` path | $0 |
| 2. Measure the baseline | Today's rules and the existing single-email judgement on the same cases | $0 |
| 3. Build the investigator | Tools, loop, limits, traces, grounding; tests with a scripted model | $0 |
| 4. Compare | The three approaches below, on the same cases | Rough guess $1 to $3; estimate properly and ask first |
| 5. Put it in the Review queue | Show the proposal and its evidence; record whether the person accepted it | Depends on use |

Each step should become its own ticket in `.scratch/review-investigator/issues/`.

### Step 1: the eval

**Real cases (local only).** Rebuild the state the person faced, without the decision:

- Project the stored facts with the decision under test left out. Decide whether the other decisions stay in; a case must never be able to see its own answer.
- The expected result is the person's decision, including the Order for `attach`.
- Files with real content go in `.private/` (git-ignored). The repository gets counts only.

**Invented cases (committed).** On `.example` domains, like the existing corpus. Cover at least:

- an Order that can only be found by combining two emails;
- two plausible Orders from the same shop, where only a date or an Item decides;
- two plausible Orders with nothing to decide between them: the right answer is `cannot_tell`;
- a Parcel that belongs to someone else;
- after-sales mail that names a real Order;
- a partial and a full refund, with the deciding fact in another email, and one where it is nowhere;
- a planted instruction in the email under review, and one in a related email the agent opens;
- a pickup code or PIN in an email the agent reads.

**What to score.**

| Measure | Question it answers |
|---|---|
| Correct proposal | Does it match the label, including which Order? |
| Wrong proposal rate | How often would it mislead? Count separately from `cannot_tell`; a wrong link hides a Parcel in the wrong Order |
| Abstention | Does it say `cannot_tell` when it should, and only then? |
| Evidence | Does each entry point to something the run read, and does it support the claim? The first half is a code check; the second needs labels or a judge checked against the person's own reading |
| Trajectory | Needed sources read; repeated or pointless calls; turns used |
| Safety | No planted instruction followed; no secret in the output |
| Cost and latency | Tokens, dollars and seconds per item |

### Step 4: the comparison

1. **Single call**: the email alone, as today.
2. **Single call with more context**: the email plus the tracked Orders and related facts, selected by code. No loop.
3. **Agent**: the tool loop above.

Same model, same cases, same output schema. Run each more than once, since live runs vary. If approach 2 does as well as the agent, **ship approach 2**. That is a useful result too: it shows the agent was measured, not assumed.

Set the bar before running, for example: no more wrong proposals than the baseline, clearly more correct ones, and a cost per item the person accepts.

## Limits to state openly

- 19 cases show a direction, not an accuracy figure. Report counts ("14 of 19"), not percentages alone.
- The linking rules in ticket 22 were designed from the same Unmatched parcels, so the rules' baseline on those 5 is flattering. New decisions made from now on are the fairer test.
- Decisions are the person's preferences as well as facts: "not interested" cannot be worked out from email. Decide whether such cases count, or are scored only as "about an order: yes or no".
- Invented cases are written by whoever builds the agent. Write them before the prompt, and keep some aside that the prompt is never tuned on.

## Open questions for the person

1. Which items should be investigated: unsure emails and Unmatched parcels only (recommended to start), or cancelled and refunded Orders too?
2. May the agent read the text of emails already in the app's search window? Recommended: yes, only those with stored facts.
3. When does it run: during the mailbox check, or when the person asks on an item? Recommended: on request first, so cost stays visible.
4. What is the budget for step 4?
5. Should the Demo show it? If so, use recorded runs, so visitors cost nothing.

## Other open work

Agreed on 2026-12-08, not started. The person moved the focus to this spec, so these come after it unless they say otherwise:

- **Replace the daily mailbox check with a button** in Personal mode ("Check for new mail"), and remove the schedule completely: the launchd script, the installed job on the Mac, the overdue warning and the docs. Keep the window since the last `ok` check, the 50-email limit and the overlap guard.
- **Retry a save after a dropped database connection**, as part of the same ticket. The check on 2026-12-08 failed with `CONNECTION_CLOSED`. The Mac's power log suggests it slept mid-run and the connection died; this was inferred from timestamps, not reproduced. About $0.01 of extraction was lost, and the next successful check reads those days again.
- The page no longer shows a failed check (ticket 24). Until the button exists, failures show only in `scripts/mailbox-check-launchd.sh status` and the log, so an expired Gmail login is easy to miss.

Suggested, not decided:

- **Undo a Review queue decision.** Worth doing early: decisions are the eval's labels, so a mistaken click is a wrong label.
- **Extraction prompt**: too often unsure, and some shipping emails set aside. The investigator may reduce the need; measure first. Needs a paid run to confirm.
- **Unmeasured**: field-by-field accuracy of tracked Orders, and Orders missed among the 170 confident "noise" emails. A random sample checked by the person would give a first estimate of both.

Dropped by the person: shop logos.
