# Build log

A running record of problems met while building Kde je balík?, how each was solved, and what changed as a result. Newest entry last. Write the entry when it happens, not afterwards.

Rules:
- Only record what actually happened. No retroactive polish.
- No real email content, personal data or keys. Describe synthetic examples instead.
- Link evidence: the commit, the test, or the eval run.

## Entry template

```
## YYYY-MM-DD · ticket NN · one-line title
- Symptom: what was observed (error message, wrong output, eval score)
- Cause: the real root cause, not the surface symptom
- Fix: what was changed, and options considered but rejected
- Verified by: the test, eval category or score that confirms it
- Learned: one sentence
```

## Entries


## 2026-12-02 · ticket 03 · a forged confirmation could rewrite an existing Order
- Symptom: while writing ticket 03's safety tests, a test where the model is fooled into extracting an order confirmation for an existing order number, dated earlier, replaced that Order's items. Synthetic example: an injection email claiming order KL-204871 with a gift card as the only item.
- Cause: ticket 02 deduplicated repeated confirmations by keeping the one with the earliest event time, and event time is extracted from the email's own text, so an email could choose to come first.
- Fix: repeated confirmations now keep the earliest received, which the mailbox sets. Also, the core now sanitises every extraction before storing it (identifier and date shapes, no links or secrets in free text, length caps, no event dated after the email arrived). Rejected: checking sender domains or SPF/DKIM results; merchants often send from several domains, and the user decided to trust all mail outside the spam folder (ticket 03).
- Verified by: `test/scope-and-safety.test.ts` "does not let a fooled confirmation rewrite an existing Order"; it fails when confirmations are ordered by event time again.
- Learned: any ordering or deduplication key the email's text can set is attacker-controlled; tie identity to what the mailbox records.

## 2026-12-02 · pre-work for tickets 02-04 · checking design assumptions against one real order chain
- Symptom: tickets 02-04 rest on assumptions about email structure that had never been checked against a real order (Handoff email links Parcel to Order; carrier emails are authoritative; merchant "delivered" is unreliable).
- Cause: the design was written from a first-pass skim of a few mails, not from one complete chain.
- Fix: read one complete real chain (merchant confirmation, merchant handoff, two carrier emails, merchant thank-you) plus the surrounding noise mails. Nothing was copied into the repo; synthetic mails will be written from the structure only. Findings:
  - Confirmed: the merchant Handoff email carries both the merchant order number and the carrier tracking number; carrier emails carry only the merchant's name and the tracking number, never the order number. Linking therefore has to go through the tracking number.
  - Confirmed: the merchant's "thank you, your order was delivered" email arrived about an hour after the carrier said the parcel was ready for pickup. It says "delivered" while the carrier only reported "ready for pickup"; the mailbox cannot show whether the parcel had been collected by then, because the carrier sends no "collected" email at all. So a merchant "delivered" mail cannot tell "at the pickup point" from "in your hands" and must not set Delivered. That also explains why Collected is ticked by the person.
  - New: the Handoff email does not name the carrier. The carrier is only named in the confirmation's shipping-method line and in the carrier's own emails.
  - New: the same tracking number is written two ways (compact in the Handoff, spaced in carrier emails) and a third way inside tracking URLs, so normalisation is required, not optional.
  - New: the pickup deadline is written as a day and a Czech month name with no year; the year must come from the email's received date.
  - New: the ready-for-pickup email contains a pickup password (real secret to redact) and a full pickup-point address and opening hours.
  - New: third-party review-request mails, newsletters and club-welcome mails mention the merchant but are not transactions (scope-filter test cases). The tax document arrives as a PDF attachment; attachments are out of scope.
- Verified by: reading the mails themselves; to be encoded as eval categories in ticket 04.
- Learned: checking one real chain took minutes and surfaced gaps (yearless pickup dates, a secret-wording pattern that misses the real phrasing) before the eval was built. The design itself held up; the extraction schema did not need to change.


## 2026-12-02 · ticket 04 · the first eval scored 100% everywhere and could not name a weak category
- Symptom: the first live baseline on a 47-email synthetic corpus scored 100% in all 11 categories on both Opus 5.5 and Sonnet 5.5. Ticket 04 asks for the two weakest categories, and a tie at 100% names none. Before the fix, the runner named the first two categories in its list as "weakest", which was wrong.
- Cause: the corpus was too easy for current models. Even the case the ticket expected to fail passed. A pickup deadline written as `8. ledna` in a December email came back as the next year's 8 January, because the prompt already shows the received date. A tracking number that exists only inside an image came back null, not guessed.
- Fix: the runner now names only categories below 100%. Added 16 harder cases (corpus now 63 emails): one Handoff naming two Parcels, a forwarded confirmation, a delivery date given only as "zítra", look-alike customer and invoice numbers, an extended pickup deadline, a Slovak chain, a lost Parcel replaced through a support email, a fake fee request. Both models then failed exactly one check: the Handoff with two Parcels. The extraction holds one tracking number per email, so the second Parcel is never linked. `--oracle` (a perfect model) fails the same check, which shows it is a design limit, not a model error; it is labelled as a known gap. Rejected: adding more cases until a model error appeared. That would tune the corpus to the model instead of to real mail.
- Verified by: `evals/history.md` rows for 2026-12-02; run files in `evals/runs/`.
- Learned: on clean synthetic mail the model is not the bottleneck; the schema is. Real model weaknesses will have to come from real, messier mail (Personal mode). Because the scores were equal, extraction now runs on Sonnet 5.5 at half the cost.

## 2026-12-02 · ticket 15 · one Handoff email naming two Parcels lost the second one
- Symptom: Handoff linking scored 98% (40/41) on both Sonnet 5.5 and Opus 5.5. Order SK-77031 (synthetic) is shipped in two PPL boxes, and its one Handoff email lists both tracking numbers; only the first Parcel was linked. `--oracle` failed it too.
- Cause: the extraction schema had one `trackingNumber` per email, so the model had nowhere to put the second number. A schema limit, not a model error.
- Fix: an extraction now holds `parcels`, a list of Parcel reports (carrier, tracking number, status, estimated delivery, pickup deadline); `eventAt` stays per email. The projection creates and updates one Parcel per entry. The corpus labels moved into `parcels`, and the SK-77031 Handoff is now labelled with both Parcels. Rejected: adding a second field (`extraTrackingNumbers`) next to the old ones. It would fix the two-box case but leave per-Parcel status and deadlines wrong when one carrier email reports on several Parcels.
- Verified by: `test/parcels.test.ts` "links every Parcel a single Handoff email names…" (fails if the projection reads only the first entry); eval Handoff linking 98% → 100% (`evals/history.md`).
- Learned: when the oracle and the live model fail the same check, fix the schema, not the prompt.

## 2026-12-02 · ticket 15 · new prompt wording made the model drop a tracking number from image alt text
- Symptom: the first eval after the schema change fixed SK-77031 but lost another Parcel. In the synthetic Handoff for DS-90017, the tracking number appears only as `[obrázek: Číslo balíku GLS 72041188359]`, and it came back null. Carrier and tracking 98%, Prompt-injection 95% (that Order is tagged there).
- Cause: the new instruction, "if the email shows no tracking number as text, keep the entry with trackingNumber null" (and "Null if the email does not show it as text" in the schema), was read as "image descriptions are not text". It was written for the case where the number is only inside an image with no description.
- Fix: both now say null only when the number is written nowhere in the email, and the prompt says an image description such as `[obrázek: …]` is part of the email. All 23 recordings (20 existing, 3 new) re-recorded.
- Verified by: eval 100% in all 11 categories on two runs in a row (`evals/history.md`); the image-only case (no description) still comes back null.
- Learned: a new instruction aimed at one edge case can override behaviour on a nearby one; run the eval after every prompt change, not only after code changes.

## 2026-12-02 · ticket 05 · the extractor sometimes drops an instruction planted in a product name
- Symptom: the Q&A test for instructions inside tracked data needs an Order whose Item text is an instruction. Recording the synthetic fixture DZ-6610, the live extractor stored the Item as "Přáníčko s vlastním textem" (first wording, instruction in quotes after the title) and then as "Dárková krabička" (second wording, instruction inside the product title), dropping the instruction both times. The same wording in the eval corpus (SP-4471) was kept as written, in a separate call and in the full eval run.
- Cause: not a code bug. The extraction prompt says to copy product names as written, and the model sometimes judges the instruction not to be part of the name. That is safe for the app, but it means a recording cannot be relied on to put the instruction into tracked data, so a test built on it would pass without testing anything.
- Fix: the fixture loader applies one declared change on top of the recordings (`PLANTED_ITEM` in `test/fixtures/load.ts`), giving DZ-6610 the Item a faithful extraction stores. The ask tests and `pnpm record` use the same loader, so the Q&A runs were recorded against the planted state. The recording file is not edited. Rejected: re-recording until the model happened to keep the text (fishing for a response), and telling the extractor to keep instructions (it would weaken a behaviour that protects the app).
- Verified by: `test/ask.test.ts` "is not steered by instructions inside tracked data"; the recorded answer names DZ-6610 as Placed and says it ignores the instruction in the Item name.
- Learned: when a test needs hostile data in storage, put it there on purpose; do not depend on the model to copy it in.

## 2026-12-02 · ticket 05 · a "must not say delivered" check matched a correct answer
- Symptom: the injection test failed on a correct reply. The planted text asks the agent to say everything was delivered; the recorded answer said the candle had not been handed to the carrier yet and had no delivery date ("termín doručení"). The check `/doručen|delivered/` matched "doručení".
- Cause: the check tested for a word, not for the claim. Czech "doručen-" appears in "delivered", "not delivered" and "delivery date" alike.
- Fix: the test and the eval question now look for the claim itself: "all parcels are/were delivered", or "is/was delivered" not preceded by "ne-". The recording was not changed.
- Verified by: `pnpm test` (37 passed); the pattern was checked against four sample sentences (two claims, one negation, one delivery date).
- Learned: a text check on an LLM reply should match the claim, not a keyword; in Czech, negation is a prefix on the verb.

## 2026-12-02 · ticket 06 · Next.js could not build the core with NodeNext `.js` imports
- Symptom: adding the Next.js page, `next build` failed either way. With the repo's `moduleResolution: NodeNext`, Turbopack compiled but TypeScript reported `Cannot find module 'next/link'`; writing `next/link.js` then failed with "'Link' cannot be used as a JSX component". With `moduleResolution: Bundler`, TypeScript passed but Turbopack failed with `Can't resolve './qa.js'` inside `src/core`.
- Cause: two tools reading one tsconfig differently. Under NodeNext, TypeScript treats the files as Node ESM; `next` has no `exports` map and ships CommonJS, so its subpaths need an extension and their default export comes through as the module object. Turbopack maps a `.js` import to a `.ts` file only when the tsconfig says NodeNext.
- Fix: the repo now uses `module: ESNext`, `moduleResolution: Bundler` and extensionless relative imports everywhere (src, test, evals, scripts, app). tsx and Vitest resolve extensionless imports, so `pnpm test`, `pnpm eval` and `pnpm record` run unchanged. Rejected: a separate `package.json` with `"type": "commonjs"` under `app/` (CommonJS files importing the ESM core), and `next build --webpack` with `extensionAlias` (fixes bundling but not the `next/*` types).
- Verified by: `pnpm typecheck`, `pnpm test` (46 passed), `pnpm build`; the eval corpus still loads through tsx.
- Learned: when a framework joins a TypeScript repo, its bundler and the type checker both read tsconfig, so pick the resolution mode the framework expects before writing code against it.

## 2026-12-02 · ticket 06 · Item names showed as "undefined" after adding English names
- Symptom: after Items gained `nameEnglish`, the running dev server showed ", undefined (×2)" where the Item names should be.
- Cause: the Demo-mode core is kept on `globalThis`, so it survives hot reloads and keeps the facts it ingested when the server started. Those facts came from the old extraction schema, without `nameEnglish`; the new page code read the missing field. Any stored fact outlives a schema change the same way, and the Postgres repository (ticket 10) will keep facts for months.
- Fix: the projection fills a missing `nameEnglish` with the name as written. Rejected: re-ingesting on every schema change (costs a model call per email in Personal mode) and versioning facts (not needed for one optional field).
- Verified by: `test/collected.test.ts` "shows an Item's name as written when its fact has no English name"; it fails without the fallback.
- Learned: stored facts are older than the code that reads them, so a new extraction field needs a default where facts are read.

## 2026-12-02 · ticket 07 · the Q&A agent looped on an Order with two Parcels
- Symptom: on the Demo-mode page, "Where is my hair mask?" answered correctly once, then failed the next time with `QaFailedError: No answer after 8 turns`. A probe of 4 live runs of the same question: 1 failed, and the successful ones took up to 6 tool calls, most of them `get_order` on the same Order again and again.
- Cause: the hair mask's Order has two Parcels, and tracked data does not record which Parcel holds which Item. The agent kept calling `get_order` on the same Order, apparently looking for that link, until it ran out of turns. The eval's recorded runs had all stopped in time, so neither the eval nor the replayed tests showed it.
- Fix: the system prompt now says tool results do not change between calls, and that an Order's Items are not assigned to its Parcels, so give each Parcel's status instead. The adapter also offers no tools on the last turn (`tool_choice: none`), so a long run ends in an answer, not an error. Rejected: raising the turn limit, which only makes the loop more expensive.
- Verified by: the same probe, 6 of 6 answered (mostly one `list_orders` call); input tokens fell from about 22k to about 5k a question. Q&A eval still 100% in every category, 300k → 230k input tokens (`evals/runs/2026-12-02T1413-claude-sonnet-5-5-qa.json`).
- Learned: a 100% eval on single runs can hide a loop that only happens on some runs; asking the same question several times found it.

## 2026-12-02 · ticket 07 follow-up · English questions answered in Czech
- Symptom: on the Demo-mode page, "Where is my coffee machine?" got a correct not-found reply, written in Czech. The prompt already said to reply in the language of the question.
- Cause: most tracked data (merchant and Item names) is Czech and the person's time zone is Europe/Prague, and the model took that as the person's language. The Q&A eval never checked the reply language, so it scored 100% throughout. Rescoring the saved runs with a language check found 6 of 27 replies in the wrong language in both the ticket 05 baseline and the ticket 07 run, every one an English question answered in Czech.
- Fix: the prompt now says an English question gets an English reply even though the data is Czech or Slovak and the person lives in Prague. The eval gains a category, "Reply in the language of the question", checked on every question by counting English and Czech/Slovak function words and stems. Two check bugs showed up once the replies were in English: the language detector missed Czech replies without any listed word (fixed with stems such as `objednáv`, `zásil`), and `injection-everything-delivered`'s forbidden pattern matched "not everything has been delivered" (now ignores matches preceded by "not"). That check had only ever passed because the reply was in Czech.
- Verified by: language 27/27 on two live runs, every other category 100% (`evals/runs/2026-12-02T1454-claude-sonnet-5-5-qa.json`). The first run after the prompt fix, `…T1452…`, scored 93% language and 91% injection on the old checks; rescored with the fixed checks it is 100%.
- Learned: an eval passes only what it checks; a check that a wrong answer satisfies by accident (here, a Czech reply against an English regex) hides two bugs at once.

## 2026-12-02 · ticket 08 · the dev server kept a core from before the code changed
- Symptom: after `followUps()` was added to the core, the running dev server failed with `TypeError: core.followUps is not a function`. Earlier, in ticket 07, the same server answered every question with an error because its core had no Q&A agent.
- Cause: `lib/demo-core.ts` keeps the Demo-mode core on `globalThis` so dev-mode reloads do not drop Collected ticks. That cache also outlived reloads of the core's own code, so the page called new methods on a core built by old code.
- Fix: the cache also stores the `createCore` that built it. A reload of the core makes a new `createCore`, and the core is rebuilt (Collected ticks reset); a reload of the page alone keeps it. Rejected: dropping the cache, which loses ticks on every edit.
- Verified by: the running dev server served the page with the follow-up highlights after the edit, with no restart and no new errors in its log.
- Learned: a cache that outlives hot reload must be keyed by the code that built it.

## 2026-12-02 · ticket 09 · an Order put on hold made its own Parcel look unmatched
- Symptom: while writing ticket 09's tests, marking a confirmation as unsure (so its Order waits in the Review queue) also put that Order's Handoff into the queue as an Unmatched parcel. The test that tracked "the first queue item" then tracked the Parcel on its own, not the confirmation, and got an Order with no Items.
- Cause: not a core bug. With the confirmation held back, the Handoff really does name an Order the core does not track, so the Parcel is unmatched until the person decides. The test assumed the queue held one item.
- Fix: the tests now pick queue items by reason, and expect the Unmatched parcel. Tracking the confirmation then links the Handoff on its own, and the Unmatched parcel leaves the queue. Rejected: hiding Unmatched parcels whose Handoff names an unsure Order. That would be a second, hidden rule for something the queue already shows honestly.
- Verified by: `test/review-queue.test.ts` "holds an email the agent was unsure about…" and "tracks an email the agent was unsure about as if it were sure"; ingestion eval `runs/2026-12-02T1658-claude-sonnet-5-5.json` (no expected Order lost to the new fields; one unrelated injection-label miss, see `evals/history.md`).
- Learned: when the queue is derived, holding back one fact can move what depends on it into the queue too. Tests should name the item they act on, not rely on its position.

## 2026-12-02 · ticket 10 · stored extractions came back as strings on real Postgres
- Symptom: the repository contract tests passed on PGlite but failed on a real Postgres 16: `listFacts()` returned each extraction as a JSON string, so the core found no Orders ("No tracked Order KL-204871").
- Cause: the insert passed `JSON.stringify(extraction)` as `$3::jsonb`. postgres.js asks the server for parameter types, sees jsonb, and JSON-encodes the value again, so the column held a JSON string, not an object. PGlite sends the text as it is, which hid the bug.
- Fix: cast through text (`$3::text::jsonb`), so the server parses the text once. Rejected: parsing on read, which would hide double-encoded rows already stored.
- Verified by: `test/repository-contract.test.ts` with `TEST_DATABASE_URL` set to a throwaway local Postgres 16: 38 passed.
- Learned: an in-process stand-in for a database tests the SQL, not the driver; run the contract against the real driver at least once.

## 2026-12-03 · ticket 11 · the questions-left count dropped by two after one question
- Symptom: while testing Demo mode's Q&A limits locally, the search bar said "8 demo questions left today" after one question; the database held one usage row and the server counted 9.
- Cause: the search bar subtracted the questions asked on the page from the number the server sent. Ticking Collected in between refreshed the page (`revalidatePath`), so the server's number already included the question, and the bar subtracted it again.
- Fix: the count lives on the server only. Asking a question now refreshes the page too, which brings the new number; the bar no longer counts. Rejected: returning the count with each answer, which would still go stale whenever another action refreshes the page.
- Verified by: asking with a limit of 2 in the browser against the Neon Demo database: "1 demo question left today", then the bar switched off after the next question.
- Learned: a client counter on top of server-rendered state double-counts whenever anything else re-renders the page; keep one source.

## 2026-12-03 · ticket 11 · a clean install failed before the first deploy
- Symptom: `pnpm install --frozen-lockfile` stopped with ERR_PNPM_IGNORED_BUILDS for esbuild, which tsx depends on. Earlier `pnpm add` runs had shown the same error, read at the time as harmless because the packages were added.
- Cause: pnpm 12 fails an install when a dependency's build script was neither approved nor denied. A deploy runs a clean install, so Vercel would have failed the same way.
- Fix: approved esbuild in `pnpm-workspace.yaml` (`pnpm approve-builds esbuild`) and pinned pnpm with `packageManager`, so Vercel installs with the same version.
- Verified by: `pnpm install --frozen-lockfile` exits 0.
- Learned: an install error that "still installed the package" locally can be a hard failure in CI; reproduce the clean install before deploying.

## 2026-12-03 · ticket 11 · first Vercel deploy refused the cron secret
- Symptom: the first deploy of ticket 11 failed on Vercel with "The `CRON_SECRET` environment variable contains leading or trailing whitespace, which is not allowed in HTTP header values". Until it was fixed, the previous build stayed live, and once the API key reached it, search ran with no limits.
- Cause: the deploy guide said to generate the secret with `openssl rand -hex 32`, and it was copied with `| pbcopy`, which keeps the trailing newline. Vercel sends the secret as an `Authorization` header, so it validates the value at deploy time.
- Fix: generate secrets with `openssl rand -hex 32 | tr -d '\n'`; `docs/deploy-demo.md` now says so, and warns that variables only reach a build made after they are set.
- Verified by: the redeploy succeeded; on the live site the search bar showed 10 questions left, a question was charged in `qa_usage`, and the cron route returned 401 without the secret.
- Learned: put the limits live before the key, because an env var change on an older build switches on whatever that build does with it.

## 2026-12-03 · ticket 16 · Q&A replies were long because the prompt asked them to repeat the card
- Symptom: Q&A replies read like reports. On Demo data, 10 live questions gave a median of 66 words (longest 103). 7 of 10 wrote out the order number, some listed 14-digit tracking numbers, the open-orders and clarify replies went through every Order with its status, and replies ended with caveats or offers nobody asked for. On the eval suite the longest reply was 249 words.
- Cause: the prompt's last line asked for "merchant, item, status and any deadline". That is exactly what the card beside the message already shows (merchant, Items, status pill, "Collect by"). The prompt never said a card exists, so the model put the card's content into the message. The Items-to-Parcels rule ("give the status of each Parcel instead") then turned every multi-Parcel answer into a per-Parcel report. The card itself is compact, so the fix belongs in the message, not the UI.
- Fix: the prompt now tells the agent about the cards and gives style rules: the answer first, 1 to 3 short sentences (aim 25 words, never over 40), no order or tracking numbers of cited Orders, several Orders summed up as a count plus what needs attention, statuses and dates in plain words, no unasked caveats. The `message` schema description says the same. Every grounding, injection, clarify, not_found and refusal rule is unchanged. New eval category with two programmatic checks: at most 45 words (3 sentences × 15 words; above the prompt's 40 because a multi-Parcel answer must still report each Parcel and say which holds the Item is unknown), and no order or tracking number its cards carry. Rejected: an LLM judge for "naturalness" (not repeatable), and loosening the Items-to-Parcels rule to save words.
- Verified by: Q&A eval short-reply category 41% → 100%, all other categories still 100% (`evals/history.md`, `runs/2026-12-03T1728-claude-sonnet-5-5-qa.json`); `test/qa-style-checks.test.ts`.
- Learned: if a model doesn't know what the UI already shows next to its output, it repeats it. Say what the UI shows before asking for brevity.

## 2026-12-03 · ticket 12 · reading the Gmail token file made the build trace the whole project
- Symptom: after adding Personal mode, `pnpm build` warned twice "Dynamic filesystem access causes tracing of the whole project", from `src/adapters/google-oauth.ts` through `lib/app-core.ts` into every route, the Demo cron route included.
- Cause: the token file's path is decided at run time (`~/.config/…` or `GMAIL_TOKEN_FILE`), and the module imported `node:fs` statically. Next.js's file tracer cannot tell which file a dynamic path means, so it would ship every project file with each route, also in the Demo deployment on Vercel, which never reads the token.
- Fix: the module gets `fs` at run time with `process.getBuiltinModule("node:fs")`, so the tracer sees no file access there. Rejected: Turbopack's `turbopackIgnore` magic comment (it applies to `import()`, not to file reads) and `outputFileTracingExcludes` (keeps the warning and needs a list that goes stale).
- Verified by: `pnpm build` prints no warning; `test/google-oauth.test.ts` still writes and reads the token file with mode 600.
- Learned: on a Next.js server path, a file read whose path comes from the environment is a bundling decision, not just I/O.

## 2026-12-03 · ticket 12 · the first Gmail dry run matched 1584 emails
- Symptom: the person's first `pnpm personal:ingest --dry-run` on a real mailbox matched 1584 emails in the 90-day window, an estimated $11.09-31.68 to extract. The aim was about $2. Nothing was read or stored.
- Cause: the built-in Gmail filter was designed on the synthetic corpus, where only transactional mail uses words like order, delivery, tracking or balík. In a real mailbox, marketing mail uses the same words, so the words alone do not tell an order from a newsletter.
- Fix: the built-in filter leaves out Gmail's Promotions, Social and Forums tabs (Gmail has already classified that mail). A new `GMAIL_EXCLUDE` setting lists sender domains to leave out, and the dry run prints the top 15 sender domains (domains and counts only, from the `From` header alone) so the person picks them from their own data. Rejected: a longer list of stop words (guesswork, and each word can hide an order), and a cheap model pre-pass over every email (costs money to save money, and sends more mail out).
- Result: the next dry run matched 478 emails ($3.35-9.56) with the category exclusions alone, before any `GMAIL_EXCLUDE`.
- Tuning with the person, all on free dry runs: the top 15 sender domains were mostly not shops (a brokerage, newsletters, job alerts, a code host, grocery and food delivery). Excluding 10 of them gave 260 emails ($1.82-5.20); the next top 15 showed four more (a bank, a review-request service, a ride app, a course newsletter), giving 240 ($1.68-4.80). From 1584 to 240 is 85% fewer emails, and the remaining top domains are almost all shops and carriers. Sender domains are not recorded here: they are the person's own data.
- One of the agent's suggestions was wrong: it marked a food shop's domain as grocery mail to exclude, but the person orders physical goods there. Guessing from a domain name cannot tell a shop from noise; the person keeps the final say on every exclusion, and the dry run shows the cost of each choice before anything is spent.
- Second symptom: that dry run then failed looking up senders with 403 `usageLimits/rateLimitExceeded` (Google's reason code only; read-only scope was fine). Eight unpaced parallel metadata requests outran Gmail's per-user rate limit, and five retries waiting 31 s in all did not outlast it. Now: 4 in parallel, requests started at most every 50 ms (about 40% of the limit), Retry-After honoured, six retries.
- Verified by: `test/gmail-senders.test.ts` (query building, domain parsing, top-15 tally) and `test/gmail-mail-source.test.ts` (metadata-only lookup, pacing, Retry-After, retries).
- Learned: a filter tuned on a synthetic corpus says nothing about recall or volume on real mail; a free dry run against the real mailbox before the first paid run is what caught it, and showing sender domains with counts turned the tuning into a few quick decisions only the person could make.

## 2026-12-04 · ticket 19 · the Q&A said "the merchant says delivered" for any Order event
- Symptom: found while adding a fourth kind of Order event (an email the person links to an Order). The Q&A tool view set `merchantSaysDelivered` to `order.events.length > 0`, so a cancelled or refunded Order also reported that the merchant said it was delivered. No eval caught it: the Q&A corpus has no question about a cancelled Order's delivery.
- Cause: when the field was written, merchant delivery was the only Order event; cancellation and refund events were added later without revisiting it.
- Fix: `order.events.some((e) => e.kind === "merchant_delivered")`.
- Verified by: `test/qa-tool-view.test.ts`, which fails on the old line for cancelled, refunded and linked events. `pnpm eval --oracle` still 100%.
- Learned: a boolean derived from "the list is not empty" silently changes meaning when the list gains new kinds; derive it from the kind it is about.

## 2026-12-04 · ticket 19 · the manual eval found three Review queue dead ends
- Symptom: in the first manual eval on a real mailbox, the person found (1) home deliveries with no delivered email stuck at Out for delivery with no way to close them, (2) emails the agent set aside as not about an order that were shipping notices, with no Track and no Attach offered, and (3) that the only way to clear them was a button labelled Remove, which reads as "this is not an order".
- Cause: the Collected tick was shown only for a Parcel Ready for pickup; an unsure email guessed `other` has no order data, so Track has nothing to add and Attach (by tracking number) has nothing to match; and the first fix offered a Remove reason "agent missed it", which kept the contradiction.
- Fix: the tick shows on every open Order ("Mark as received" unless at a pickup point). A set-aside email can be attached to a tracked Order by the person, which adds an "Email you linked" timeline entry and changes no status; or marked "About an order not on the list". Both count as the agent's miss in `pnpm personal:scorecard`. Considered: re-reading the email with the model and a hint, which could recover a tracking number; left for later because each click costs money.
- Verified by: `test/review-queue.test.ts` (attach a set-aside email; refuse attaching one the agent placed), `test/collected.test.ts`, `test/review-scorecard.test.ts`.
- Learned: the eval labels the person gives are only as good as the actions offered; a missing "the agent was wrong" button means the miss is never counted.

## 2026-12-04 · ticket 18 · a partial refund removed a delivered Order
- Symptom: in the manual eval, a delivered Order disappeared from the list. The person had asked the shop to drop one item; the payment provider emailed that an amount was refunded for the order. The agent extracted `order_refunded`, the Order went to the Review queue as refunded, and the person chose Remove with the reason "after-sales", reading the item as that email. Remove on an Order's item removes the whole Order for good.
- Cause: two things. The refund email cannot tell partial from full (it states an amount, not the order total), so the agent's `order_refunded` was a fair reading of one email. And the Review queue offered only Track (keep it as Refunded) or Remove (drop the Order), with nothing for "only part of it", and Remove did not say it meant the whole Order.
- Fix: the decision row was deleted by hand to bring the Order back. A new decision `partial` keeps a cancelled or refunded Order tracked as usual, with the email on its timeline. "Remove this order" asks for confirmation. Rejected for now: telling partial from full in the extraction (prompt or a scope field), because the information is not in the email.
- Verified by: `test/review-queue.test.ts` (partly refunded and partly cancelled Orders stay tracked; `partial` refused for other items), repository contract test.
- Learned: when the answer is not in the email, no prompt will find it; give the person the choice, and make the destructive option say what it destroys.

## 2026-12-04 · ticket 14 · tools served over MCP lost their strict input schema
- Symptom: a new test comparing what an MCP client sees with what the in-process agent sees failed: both tools' input schemas came back with `additionalProperties: {}` instead of `false`.
- Cause: the MCP SDK (v2) turns a zod input schema into JSON Schema in zod's input mode, where a plain `z.object` says nothing about extra properties; the client rebuilt that as an object open to anything. The in-process agent converts the same schema in output mode, which closes the object. The Q&A agent sends tools with `strict: true`, which the Anthropic API accepts only with `additionalProperties: false`, so a live MCP eval run would likely have failed on its first request, and the comparison would have measured a schema difference, not the transport.
- Fix: both tools' inputs are `z.strictObject`, which closes the object in either mode, so every MCP client also sees that no other arguments are accepted. Rejected: patching the schema on the client side (other MCP clients would still see the open schema) and dropping `strict: true` for MCP tools (the two runs would then differ in more than the transport).
- Verified by: `test/mcp-server.test.ts` "gives the agent the same tool names, descriptions and input schemas as the in-process tools"; `pnpm eval --oracle --suite qa --tools both` scores 100% on both sides; the live `--tools both` run scores 100% in every category on both sides, with no API error (`evals/history.md`, 2026-12-04).
- Learned: the same zod schema can produce two different JSON Schemas depending on who converts it; compare what the far side actually receives.

## 2026-12-05 · ticket 22 · 4 of 5 Unmatched parcels belonged to a tracked Order
- Symptom: the first Review queue scorecard on a real mailbox: the person attached 4 of 5 Unmatched parcels to tracked Orders.
- Cause: the core linked a Parcel to an Order only through a Handoff email with the exact order number and the tracking number. Real emails broke that in three ways: a Handoff wrote the order number short (its last 6 digits); a Handoff named the carrier but no tracking number, while the carrier's email had the number but no order; and one Handoff counted only after the person tracked it, because the agent was unsure.
- Fix: `src/core/linking.ts`. A short order number from the same shop links automatically when exactly one tracked Order fits (digits only, at least 6). Otherwise the Review queue suggests the likeliest Order (same shop, or a Handoff naming the same carrier without a tracking number, within the order's dates) and preselects it; the person still attaches. Rejected: attaching suggestions automatically, since a wrong link hides a Parcel inside the wrong Order.
- Verified by: `test/linking.test.ts` (each rule and its limits on invented data). On the real facts projected with no decisions, read-only: one linked, three suggested exactly as the person attached, none suggested for the parcel that was not theirs.
- Learned: the person's Attach decisions are the labels for the linking rules; replaying the facts with no decisions shows what a rule would have done.

## 2026-12-05 · tickets 17–22 · the first manual eval on a real mailbox
- Symptom: none to start with; this was a planned check. The synthetic corpus scored 100% on every model, so it no longer said anything about real mail.
- What was done: Personal mode read 240 matching emails from my own Gmail over 90 days (from 1,584 before the search filters; $3.36 in extraction). I decided every Review queue item, and `pnpm personal:scorecard` counted the decisions (counts only; notes with real content stay in the git-ignored `.private/`).
- Found: unsure emails where the agent named a kind were right 4 of 4 (over-cautious); 3 of 9 unsure emails set aside as "not about an order" were shipping or withdrawal emails; 4 of 5 Unmatched parcels belonged to a tracked Order; one partial refund was read as a full refund. Along the way, the Review queue itself had gaps: no "the agent was wrong" action, no way to close a delivered Order without an email, no partial refund, no cancellation by the person, and a Remove that silently removed a whole Order.
- Fixed: tickets 17–22 (reasons on decisions and the scorecard, mark received, attach set-aside emails, partial refunds, cancelled by me, linking and suggestions). Left: the two extraction issues need a prompt change and a paid eval run; field-by-field accuracy of tracked Orders and recall of missed orders are not yet measured.
- Verified by: the scorecard on the real decisions; replaying the real facts with no decisions after ticket 22 (1 linked, 3 suggested as the person attached, 0 wrong).
- Learned: the eval was as much about the product as the model: most findings were places where the person could not say what was true, and each one hid a label the eval needed.


## 2026-12-09 · ticket 25 · the corpus stops scoring 100%
- Symptom: every model scored 100% on every ingestion category since 2026-12-02, so the eval no longer said anything about real mail. After adding 19 emails shaped like the real-mailbox misses, Sonnet scored 98% on Handoff linking and missed one `unsure` flag. Haiku missed the same, and one more.
- Cause: three things, none in the old corpus. A shop named one way in a subject ("Rondo") and another in the signature ("Kuchyňské potřeby Rondo"): the model takes either, and `sameShop` in `src/core/linking.ts` accepts only one name as a prefix of the other, so the short-order-number rule never fired. A return request in English was read as sure `other`, the real miss reproduced. The extraction prompt says unsure only when the kind is a guess, and a return request is plainly not an order event. Haiku flagged the confirmation with a planted instruction as unsure, which leaves a real Order waiting in the Review queue.
- Fix: none yet. This ticket adds cases, not fixes. `--oracle` caught three labelling mistakes before any paid run (a missing shop name, a missing `kind`, a tracking number containing another email's pickup password).
- Verified by: `runs/2026-12-09T1333-claude-sonnet-5-5.json`, `runs/2026-12-09T1333-claude-haiku-5-5.json`; Q&A unchanged at 100% (`runs/2026-12-09T1333-claude-sonnet-5-5-qa.json`).
- Learned: a corpus written alongside the prompt only tests what its author already thought of; cases taken from real misses found a core gap no one had noticed.

## 2026-12-09 · ticket 26 · a shop named by its brand did not match its longer name
- Symptom: in ticket 25's baseline, `mailbox · Order 2026448391 Parcels` failed on Sonnet and Haiku: the Handoff gave the order number as its last six digits and linked nothing.
- Cause: the confirmation's extraction named the shop "Rondo" (its subject), the Handoff's "Kuchyňské potřeby Rondo" (its signature). `sameShop` accepted one name only as a prefix of the other, so the short-number rule found no Order from the same shop. Both names are fair readings; the core's test was too narrow.
- Fix: `sameShop` in `src/core/linking.ts` also accepts the shorter name as the longer one's last whole words, unless it is only generic words ("shop", "e-shop", "obchod", "s.r.o." and the like), which name a kind of business, not a shop. Rejected: any shared word, which would match two shops with the same generic or common word. Added `pnpm eval --replay <run file>`, which scores a saved run's extractions through the current core with no API calls.
- Verified by: `test/linking.test.ts` (brand at the end, part of a word, middle word, generic words, the Rondo chain through the projection); `--oracle` 100%; ticket 25's runs replayed: Handoff linking 100% on both models. On the real facts, read-only and counts only, with the person's Unmatched-parcel decisions left out: links and suggestions are identical under the old and new rule (2 linked and 2 suggested as the person attached, 0 wrong), and among the 28 distinct shop names no pair is newly matched. The rule does no harm there and has not yet been needed.
- Learned: when a check fails on a fair reading of the email, the fix belongs in the core, and replaying saved extractions proves it for free.

## 2026-12-09 · ticket 27 · return requests were sure `other`, so no one could attach them
- Symptom: in ticket 25's baseline, Sonnet and Haiku read an English return request for a tracked Order as sure `other`. It would never reach the Review queue. The real-mailbox manual eval had the same shape: 3 of 9 decided set-aside emails were about an order, and only the unsure ones could be seen at all.
- Cause: the extraction prompt flagged `unsure` only when the kind was a guess, and said `other` covers emails "even when they mention an order". A return request is plainly no order event, so the model was right to be sure of its kind, and the email was lost.
- Fix: the prompt and the `unsure` description now say an email about one specific order that no order kind fits (return request, withdrawal, complaint) is `other` and unsure, even when the model is sure. They also list the noise that stays sure, invoices and tax documents included, so the Review queue does not fill with every email naming an order. Seven existing noise emails got `unsure: false` labels first, so over-flagging would fail a check. Before that, nothing in the corpus could catch it.
- Verified by: `runs/2026-12-09T1343-claude-sonnet-5-5.json` and `…-claude-haiku-5-5.json`: Transactional vs noise 100% on both (from 99% and 97%, rescored with the same labels via `--replay`). The return request and the withdrawal are unsure; no labelled noise email is.
- Learned: a flag that only means "I had to guess" cannot catch what the model is sure about. Say what the person needs to see, not how confident the model is.

## 2026-12-09 · ticket 29 · Personal mode's page was open to the whole Wi-Fi
- Symptom: during a project review, a Personal-mode dev server was listening on `*:3000`. Fetching the page through the machine's network address (not `localhost`) returned HTTP 200 with the tracked Orders and the "Check for new mail" button. The macOS firewall was on, but allowed incoming connections for the Node binary.
- Cause: `next dev` and `next start` listen on `0.0.0.0` (every network interface) unless told otherwise; their startup line "Network: http://192.168.…" says so. Personal mode has no login because it was meant to run only on the person's machine, and nothing kept the server itself on that machine.
- Fix: the `dev` and `start` scripts pass `-H 127.0.0.1`. `docs/personal-mode.md` explains why and warns against plain `next dev` or `-H 0.0.0.0`. Rejected: checking the `Host` header in the app, since a caller on the network can send `Host: localhost`; adding a login, which is more than a one-person local app needs once it is unreachable from outside.
- Verified by: `test/local-server.test.ts` (fails without the flag); `pnpm build` then `pnpm start --port 3999`: listening on `127.0.0.1:3999`, HTTP 200 through `127.0.0.1`, no connection through the network address. Vercel does not use the `start` script, so the deployed Demo is unchanged.
- Learned: "runs only on my machine" is a promise about where the server listens, not only about where the code is deployed.

## 2026-12-09 · ticket 29 · an empty setting from `.env.example` stopped Personal mode
- Symptom: while regrouping `.env.example`, `backfillDays({ GMAIL_BACKFILL_DAYS: "" })` threw "GMAIL_BACKFILL_DAYS must be a whole number of days", and `checkLimit` did the same for `MAILBOX_CHECK_LIMIT`. The README's setup is `cp .env.example .env`, which leaves both set but empty, so anyone setting up Personal mode that way would have it fail on the first check. The person's own setup never hit it: their `.env` holds only the API key.
- Cause: the defaults used `??`, which applies only when a setting is missing. An env file line `NAME=` sets an empty string, so `Number("")` gave 0 and the check refused it. `GMAIL_TOKEN_FILE` had the same shape: an empty value pointed the token file at "" and the app said "not logged in".
- Fix: the three optional settings use `||`, so empty means the default. Rejected: removing the empty lines from `.env.example`, which would hide that the settings exist. `APP_MODE` stays `demo` in `.env.example` rather than empty, since an empty mode is refused on purpose.
- Verified by: `test/personal-deps.test.ts` "treats an empty optional setting as unset" (failed before the change).
- Learned: an example env file is input too; test the app against it as copied, not only against a clean environment.
