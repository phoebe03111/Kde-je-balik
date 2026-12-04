# 01: Walking skeleton: merchant confirmation becomes a tracked Order

**What to build:** Feeding a merchant order confirmation email (Czech or English) through the core's `ingest` produces a tracked Order with its Items and a Source reference, stored in an in-memory repository. This sets up the framework-free TypeScript core with its single public interface (`ingest` and `ask`, the latter a stub for now) and the three injected adapters: mail source, LLM client (Anthropic SDK), and repository. It also sets up the deterministic test tier: recorded LLM responses plus the in-memory repository, run on every change.

**Blocked by:** None (can start immediately)

**Status:** resolved (4b87819, 2026-12-02)

- [x] `ingest` accepts mail messages from an injected mail source and returns the tracked records
- [x] A Czech and an English merchant confirmation each produce one Order with merchant name, merchant order number and Items, named as the merchant names them
- [x] Every stored fact carries a Source (message identifier); no email body is stored
- [x] Mail source, LLM client and repository are interfaces injected into the core; an in-memory repository and a recorded-response LLM client exist
- [x] A handful of synthetic fixture emails (no real personal content) live with the tests
- [x] Deterministic tests assert only on what `ingest` returns and what the repository holds, never on prompts or internal calls
- [x] One command runs the deterministic tests

## Comments

**2026-12-02:** Implemented on branch `ticket/01-walking-skeleton`. Three deterministic tests through `ingest` (Czech confirmation, Czech + English mailbox, no email body stored); `pnpm test` runs them. The live `AnthropicLlmClient` (Claude Opus 5.5, structured outputs, server-side refusal fallback) typechecks but has not been run: no API key was available. The fixture recordings are hand-written until they can be recorded live.
