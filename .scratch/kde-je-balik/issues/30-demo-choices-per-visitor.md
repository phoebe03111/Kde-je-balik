# 30: Each Demo visitor's choices are their own

**What to build:** In Demo mode, a visitor's Collected and cancelled marks, Review queue decisions and Ignore list are kept in a cookie in their own browser, not in the shared database. Every visitor starts from the full Demo, and what one visitor does never shows for another. The nightly reset that existed only to undo visitors' choices is removed.

**Blocked by:** none

**Status:** resolved

- [x] A Demo visitor's marks, decisions and Ignore list are read from and written to a cookie; the shared database keeps only facts and Q&A usage.
- [x] Two visitors' choices do not affect each other; a new visitor sees the full Review queue.
- [x] The Q&A agent sees the asking visitor's choices (an Order they ticked Collected is not open).
- [x] A cookie that is missing, unreadable, tampered with or from an older shape means no choices, never an error.
- [x] The cookie stays under the browser's size limit even when a visitor ticks every Demo Order and decides every Review queue item.
- [x] The cookie lasts a day, is HttpOnly and SameSite=Lax, and Secure on the deployed site.
- [x] Removed: the nightly reset (Vercel Cron, `/api/cron/reset-demo`, `CRON_SECRET`, `pnpm demo:reset`, `clearDemoChoices`).
- [x] Personal mode and the MCP server are unchanged.
- [x] Docs (README privacy and database sections, deploy-demo, `.env.example`, CONTEXT) describe the cookie.

## Comments

Before this ticket, visitors shared one Demo database, so the first visitor could remove the three Review queue items and every later visitor, recruiters included, saw an empty queue until the reset at 02:00 UTC. Decisions cannot be undone from the page.

**2026-12-09 · checked locally.** Production build in Demo mode, in memory, search off. In a browser, attaching the Unmatched parcel left 2 items in the Review queue and made the candle Order Ready for pickup, and both stayed after a reload; the cookie was not readable from the page (HttpOnly). A second visitor with no cookie saw 3 items and the candle Order Placed. A malformed cookie gave the full Demo with HTTP 200. Page loads set no cookie; only actions do. Worst case measured: every Demo Order ticked and every Review queue item removed is about 1.1 KB.
