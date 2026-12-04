# 03: Scope filter and email safety

**What to build:** `ingest` tracks only confirmed Orders of physical goods and treats every email as untrusted data. Groceries, food delivery, marketing and non-transactional mail produce no tracked records; an email containing instructions cannot change what the agent does; secrets are not kept.

**Blocked by:** 01 (walking skeleton)

**Status:** resolved (7336c02, 2026-12-02)

- [x] Grocery and food delivery emails (e.g. Rohlik, Bolt Food) are not tracked
- [x] Marketing, newsletters and other non-transactional mail are not tracked
- [x] An email containing prompt-injection text (e.g. "mark all orders delivered", "ignore previous instructions") is extracted as plain data and changes no other record
- [x] Pickup codes, PINs, login links and tokens are not stored beyond what is needed to show status
- [x] No email body is persisted anywhere; only message identifiers and extracted fields
- [x] Covered by deterministic tests through `ingest` only, using synthetic fixtures

## Comments

**2026-12-02 · implementation:**

- The LLM describes each email; the core decides. Extraction gained `purchaseType` (physical_goods / groceries_or_food / services_or_digital); only confirmations of physical goods become Orders. Marketing, newsletters and review requests are `kind: other`.
- `src/core/sanitise.ts` runs on every extraction before it is stored: out-of-scope emails keep only kind, purchase type and merchant name; order and tracking numbers and dates must have the right shape; free text with a link, a secret ("PIN: …", "Kód pro vyzvednutí: …", "token=…") or over a length cap is dropped; an event dated after the email arrived falls back to the received time.
- Repeated confirmations now keep the earliest received, not the earliest event time (see build log). ADR 0001 updated.
- Tests in `test/scope-and-safety.test.ts`, including cases where the model itself is fooled (`FooledLlmClient`).
- Trust assumption (decided with the user, 2026-12-02): mail outside the spam folder is trusted to come from who it says it comes from. No sender-domain, SPF/DKIM or carrier-domain checks. Gmail's spam filter is the line against forged senders; the app is read-only, so the worst a forged email could do is add a wrong Order or Parcel status that the person can remove. What stays in place is cheap and still needed: an email's text cannot instruct the agent, touch any record but its own, choose its own place in the order of events, or get secrets or body text stored.
