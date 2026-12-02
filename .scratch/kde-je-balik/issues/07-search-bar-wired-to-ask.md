# 07: Search bar wired to `ask`

**What to build:** On the Demo-mode page, the person types "where is my X?" into a search bar and sees the agent's answer: matching Orders with status and deadline, a clarifying question when several match, or a plain "not found".

**Blocked by:** 05 (`ask`), 06 (Demo-mode page)

**Status:** ready-for-human (implemented, awaiting review)

- [x] A search bar on the page sends the question to `ask` server-side; the API key never reaches the browser
- [x] Matching Orders in the answer link to the same Order view as the list
- [x] Clarifying questions, not-found answers and refusals display clearly
- [x] Loading and error states are handled

## Comments

Implemented on branch `ticket/07-search-bar-wired-to-ask`, 2026-12-02.

- The ask box from the prototype sits under the masthead (`app/ask-box.tsx`), with four example questions, one per kind of reply. It calls the `askQuestion` server action, which runs `core.ask` with the live `AnthropicQaAgent`. The key is read from the server's environment, `lib/demo-core.ts` is marked `server-only`, and a production build's browser bundle has no key and no SDK. Without a key the box is disabled and says why. Questions are capped at 300 characters.
- Each Order in an answer links to its card in the list (`#order-<number>`), which is highlighted on arrival. The card shows Item names in English with quantities, as the list does; the agent still matches on names as written.
- Each kind of reply is labelled and coloured: Answer, Which one do you mean? (amber), Not found and Can't do that (grey), errors (red, `role="alert"`). While asking, the button reads "Asking…", the examples are disabled and a placeholder card shows the question. Server errors are logged on the server; the browser gets a plain message.
- Demo mode's "now" is fixed at Thu 26 Nov 2026, 09:00 Prague, the morning the ask tests use, so "today" and the pickup deadlines match the invented emails. The masthead says so.
- Bug found while testing: the agent sometimes looped on `get_order` for an Order with two Parcels and gave up after 8 turns. Fixed with two prompt lines and no tools on the last turn; see the build log. The "open" wording ticket 06 left for this ticket is fixed in the same prompt change (Collected Orders are not open). Q&A eval still 100% in every category, cheaper ($0.56, was $0.71); recorded in `evals/history.md`.
- Not done: no rate limit or spend cap on the search bar. Each question costs about $0.02. Ticket 11 has to add both before the demo is public.
