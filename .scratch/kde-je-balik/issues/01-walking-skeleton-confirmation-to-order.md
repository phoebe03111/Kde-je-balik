# 01: Walking skeleton: merchant confirmation becomes a tracked Order

**What to build:** Feeding a merchant order confirmation email (Czech or English) through the core's `ingest` produces a tracked Order with its Items and a Source reference, stored in an in-memory repository. This sets up the framework-free TypeScript core with its single public interface (`ingest` and `ask`, the latter a stub for now) and the three injected adapters: mail source, LLM client (Anthropic SDK), and repository. It also sets up the deterministic test tier: recorded LLM responses plus the in-memory repository, run on every change.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `ingest` accepts mail messages from an injected mail source and returns the tracked records
- [ ] A Czech and an English merchant confirmation each produce one Order with merchant name, merchant order number and Items, named as the merchant names them
- [ ] Every stored fact carries a Source (message identifier); no email body is stored
- [ ] Mail source, LLM client and repository are interfaces injected into the core; an in-memory repository and a recorded-response LLM client exist
- [ ] A handful of synthetic fixture emails (no real personal content) live with the tests
- [ ] Deterministic tests assert only on what `ingest` returns and what the repository holds, never on prompts or internal calls
- [ ] One command runs the deterministic tests

## Comments
