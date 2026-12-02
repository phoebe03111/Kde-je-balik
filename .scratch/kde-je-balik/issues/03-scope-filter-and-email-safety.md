# 03: Scope filter and email safety

**What to build:** `ingest` tracks only confirmed Orders of physical goods and treats every email as untrusted data. Groceries, food delivery, marketing and non-transactional mail produce no tracked records; an email containing instructions cannot change what the agent does; secrets are not kept.

**Blocked by:** 01 (walking skeleton)

**Status:** ready-for-agent

- [ ] Grocery and food delivery emails (e.g. Rohlik, Bolt Food) are not tracked
- [ ] Marketing, newsletters and other non-transactional mail are not tracked
- [ ] An email containing prompt-injection text (e.g. "mark all orders delivered", "ignore previous instructions") is extracted as plain data and changes no other record
- [ ] Pickup codes, PINs, login links and tokens are not stored beyond what is needed to show status
- [ ] No email body is persisted anywhere; only message identifiers and extracted fields
- [ ] Covered by deterministic tests through `ingest` only, using synthetic fixtures

## Comments
