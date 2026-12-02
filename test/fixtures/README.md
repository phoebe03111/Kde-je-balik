# Test fixtures

All emails here are synthetic. They name invented merchants on `.example` domains and contain no real personal content.

- `emails/<id>.json`: one email per file (`id`, `from`, `subject`, `receivedAt`, `body`).
- `recorded/<id>.json`: the LLM extraction for the email with the same id, replayed by `RecordedLlmClient` so deterministic tests never call the API. Each recording must match `ExtractionSchema`.

The recordings so far are hand-written: they state what a correct extraction looks like. Once an API key is available, they can be replaced with real recorded responses from `AnthropicLlmClient`.

Tests that check what the core does when the model is fooled by an email do not change these recordings. They override fields for one message inside the test (`FooledLlmClient` in `test/scope-and-safety.test.ts`).
