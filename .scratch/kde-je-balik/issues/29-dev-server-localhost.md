# 29: The local app listens on this computer only

**What to build:** `pnpm dev` and `pnpm start` listen on `127.0.0.1` instead of every network interface, so Personal mode's page cannot be opened from another device on the same network. Starting either mode locally takes one command, and `.env.example` says which settings each use needs.

**Blocked by:** none

**Status:** resolved

- [x] `pnpm dev` and `pnpm start` pass `-H 127.0.0.1` to Next.js. A test fails if either loses it.
- [x] Started with the new script, the app answers on `127.0.0.1` and not on the machine's network address.
- [x] `docs/personal-mode.md` says why, and warns against plain `next dev`, `next start` or `-H 0.0.0.0`.
- [x] `pnpm dev:demo` and `pnpm dev:personal` start that mode whatever `.env.local` says, also on `127.0.0.1`. `pnpm dev` still follows `APP_MODE`.
- [x] `.env.example` is grouped by use (search and evals, Demo on Postgres and the deployed Demo, Personal mode, MCP over HTTP), says which settings are required and the defaults of the optional ones, describes the button instead of the removed daily check, and lists `MCP_ALLOWED_HOSTS`.
- [x] An optional setting left empty, as `cp .env.example .env` leaves it, means its default (`GMAIL_BACKFILL_DAYS`, `MAILBOX_CHECK_LIMIT`, `GMAIL_TOKEN_FILE`).
- [x] `docs/personal-mode.md` explains the three start commands.
- [x] Build log entries.

## Comments

Found while reviewing the project on 2026-12-09: a Personal-mode dev server was listening on `*:3000`, its page answered on the machine's network address with HTTP 200, and the macOS firewall allowed incoming connections for the Node binary. Personal mode has no login, so anyone on the same network could read the tracked Orders, ask questions on the person's API key and start a mailbox check.

Vercel does not use the `start` script, so the deployed Demo is unaffected.

A Host-header check in the app was considered and rejected: a caller on the network can send `Host: localhost`, so only the listening address keeps them out.
