# 07: Search bar wired to `ask`

**What to build:** On the Demo-mode page, the person types "where is my X?" into a search bar and sees the agent's answer: matching Orders with status and deadline, a clarifying question when several match, or a plain "not found".

**Blocked by:** 05 (`ask`), 06 (Demo-mode page)

**Status:** ready-for-agent

- [ ] A search bar on the page sends the question to `ask` server-side; the API key never reaches the browser
- [ ] Matching Orders in the answer link to the same Order view as the list
- [ ] Clarifying questions, not-found answers and refusals display clearly
- [ ] Loading and error states are handled

## Comments
