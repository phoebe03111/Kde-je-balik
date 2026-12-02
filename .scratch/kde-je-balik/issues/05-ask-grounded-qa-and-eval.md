# 05: `ask`: grounded Q&A and its eval

**What to build:** A person asks "where is my X?" through the core's `ask` and gets a direct answer built only from tracked data. A separate Q&A agent answers using read-only tools over the repository; it never reads email. The eval command gains Q&A categories with a recorded baseline.

**Blocked by:** 02 (Parcels and Events), 04 (corpus and eval harness)

**Status:** ready-for-agent

- [ ] `ask` returns matching Orders with merchant, Item names, status and deadline
- [ ] It answers status lookups, "what is still open", and deadline questions
- [ ] When several Orders match, it asks which one is meant instead of guessing
- [ ] When nothing matches, it says so and never invents a Parcel
- [ ] It refuses write requests (cancel, mark Collected, send mail); it has no write tools
- [ ] Text in tracked data that looks like instructions does not steer it
- [ ] Deterministic tests cover these behaviours with recorded LLM responses
- [ ] The eval command prints Q&A scores for: status lookup; list of open Orders; deadline questions; ambiguity; not found; refusal of write requests; prompt injection through retrieved data
- [ ] Q&A baseline scores are recorded next to the ingestion baseline

## Comments
