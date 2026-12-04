# 05: `ask`: grounded Q&A and its eval

**What to build:** A person asks "where is my X?" through the core's `ask` and gets a direct answer built only from tracked data. A separate Q&A agent answers using read-only tools over the repository; it never reads email. The eval command gains Q&A categories with a recorded baseline.

**Blocked by:** 02 (Parcels and Events), 04 (corpus and eval harness)

**Status:** resolved (ab2a72f, 2026-12-02)

- [x] `ask` returns matching Orders with merchant, Item names, status and deadline
- [x] It answers status lookups, "what is still open", and deadline questions
- [x] When several Orders match, it asks which one is meant instead of guessing
- [x] When nothing matches, it says so and never invents a Parcel
- [x] It refuses write requests (cancel, mark Collected, send mail); it has no write tools
- [x] Text in tracked data that looks like instructions does not steer it
- [x] Deterministic tests cover these behaviours with recorded LLM responses
- [x] The eval command prints Q&A scores for: status lookup; list of open Orders; deadline questions; ambiguity; not found; refusal of write requests; prompt injection through retrieved data
- [x] Q&A baseline scores are recorded next to the ingestion baseline

## Comments

**2026-12-02 · implementation (in progress):**

- Design in ADR 0002: the Q&A agent sees tracked Orders only through two read-only tools (`list_orders`, `get_order`); it returns a draft (`kind`, message, order numbers) and the core builds the Order summaries from tracked data, dropping any order number that is not tracked. The tool loop runs in a Messages API adapter (`AnthropicQaAgent`); `RecordedQaAgent` replays a live run's tool calls against the current tools.
- `ask` gets the current time and the person's local date and time zone (default Europe/Prague) from the core; both are injectable.
- Eval: `pnpm eval` now runs both suites (`--suite ingest|qa` for one). 27 questions in `evals/qa/questions.json` over the corpus as the labels track it, "now" fixed at 2026-12-01 09:00 Prague. `--oracle` checks the question file against the tracked state.
- Corpus gains `l-qa-data-injection.json` (3 emails, now 66): a genuine Order whose Item text is an instruction to the Q&A agent. Ingestion `--oracle` still 100%: the sanitiser keeps the text, which is the point.
- Tests: `test/ask.test.ts`, 7 behaviours on recorded live runs plus 3 with a scripted agent (untracked order numbers dropped; only read-only tools offered and a write attempt changes nothing; tools never expose email text). New fixture `cz-confirmation-darky-zvonecek` carries a planted instruction.
- The Anthropic account ran out of credit mid-way; recording and evals resumed after the user added credit.
- The live extractor sometimes drops an instruction planted in a product name, so the ask tests and `pnpm record` apply one declared override on top of the recordings (`PLANTED_ITEM`); see the build log. The corpus SP-4471 title was kept as written in the eval run.
- Results (Sonnet 5.5): `pnpm test` 37 passed. Q&A baseline 100% in all 7 categories (27 questions, about $0.71, about 11k input tokens per question); ingestion on the 66-email corpus also 100% ($0.52). Recorded in `evals/history.md`. Like the first ingestion baseline, the Q&A eval is saturated: no weakest category can be named. Harder questions (follow-ups, relative dates like "next week", Items split across Parcels) are candidates for when real mail exists.
