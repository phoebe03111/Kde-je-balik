# Test fixtures

All emails here are synthetic. They name invented merchants on `.example` domains and contain no real personal content.

- `emails/<id>.json`: one email per file (`id`, `from`, `subject`, `receivedAt`, `body`).
- `recorded/<id>.json`: the LLM extraction for the email with the same id, replayed by `RecordedLlmClient` so deterministic tests never call the API. Each recording must match `ExtractionSchema`.
- `questions.json`: questions for the `ask` tests, asked of the whole fixture mailbox at a fixed time.
- `recorded-qa/<id>.json`: a live Q&A run for the question with the same id: the tool calls it made and its answer. `RecordedQaAgent` replays the tool calls against the current tools and returns the answer. The mailbox these runs see has one declared change on top of the recordings: `PLANTED_ITEM` in `load.ts` puts an instruction into an Item of DZ-6610, because the live extractor sometimes drops it.

Re-record them from the live model with `pnpm record` (all) or `pnpm record <id> ...` (some email or question ids), after any prompt or model change, then run `pnpm test`. Q&A runs are recorded over the whole fixture mailbox as the extraction recordings describe it, so re-record them after changing an extraction recording. If a test fails because the real response differs from what the test assumed, fix the test or the core, never the recording.

Tests that check what the core does when the model is fooled by an email do not change these recordings. They override fields for one message inside the test (`FooledLlmClient` in `test/scope-and-safety.test.ts`).
