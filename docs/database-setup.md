# Setting up a Postgres database

Kde je balík? stores tracked data in memory by default, which is lost on restart. To keep it, point the app at any Postgres database (version 15 or later). The app uses plain Postgres only, so any provider works.

Use **one database per mode**, each with its own credentials. Demo data and a real mailbox never share a database or a connection string.

- **Demo mode** runs on [Neon](https://neon.tech) (project `kde-je-balik-demo`, AWS Frankfurt, Postgres 17).
- **Personal mode** is meant to run on a local Postgres (for example in Docker) on the person's own machine. Not set up yet; see ticket 12.

## 1. Create the database

Any of these works:

- **Neon or another hosted Postgres:** create a project and copy its connection string. Keep the password in a password manager.
- **Local Postgres in Docker:**

  ```sh
  docker run -d --name kde-je-balik-db -p 5432:5432 \
    -e POSTGRES_PASSWORD=<password> -v kde-je-balik-db:/var/lib/postgresql/data postgres:17
  ```

  The connection string is then `postgres://postgres:<password>@localhost:5432/postgres`.

## 2. Create the tables

The schema is in `supabase/migrations/` (the folder keeps the name it was first created under). Apply each `.sql` file in that folder to the empty database once, oldest first:

```sh
psql "$DATABASE_URL" -f supabase/migrations/20261202000000_initial_schema.sql
```

On Neon you can instead paste the file into the console's **SQL Editor** and run it.

Check it worked: the database has the tables `facts`, `collected`, `review_decisions`, `ignore_list` and `qa_usage`, and `review_decisions` has a `reason` column. Running a migration a second time fails (the tables already exist), so apply each file only once.

## 3. Point the app at it

In `.env.local` (git ignores it; never commit a connection string):

```sh
REPOSITORY=postgres
DATABASE_URL=<connection string>
```

Start the app (`pnpm dev`). Tick an Order as Collected, restart the app, and the tick is still there.

### Pooled connections on serverless hosts

On a serverless host (for example Vercel), each request can start a new process, and each process opens its own connections. Use the provider's **pooled** connection string there; on Neon it is the host name that contains `-pooler`. The adapter does not use prepared statements, so transaction-mode poolers (PgBouncer) work. A local or long-running server can use either string.

Hosted providers require TLS. Keep the `sslmode=require` the provider puts in the connection string; the driver (postgres.js) reads it from there.

## What is stored, and who can read it

- **Stored:** per email, its message id, when it was received, and what the model extracted (merchant, order number, Items, tracking numbers, statuses, dates). Plus the person's Collected ticks, Review queue decisions and Ignore list.
- **Never stored:** email bodies, senders, subjects, or any key or token. A test (`test/repository-contract.test.ts`) fails if a column is added without updating its list.
- **Who can read it:** whoever has the connection string. Treat it as a secret.
- **Row level security:** the migration turns RLS on for every table with no policies. That was written for Supabase, whose Data API would otherwise let its public keys read the tables. Neon and a plain Postgres have no such API by default, so there it changes nothing: the app connects as the tables' owner, which RLS does not restrict. It is kept as a safeguard in case a Data API is ever turned on.

## Running the contract tests against a real Postgres

The repository tests run on PGlite (an in-process Postgres) by default. To also run them against a real server, set `TEST_DATABASE_URL`. Each run creates its own schema and drops it afterwards. Point it only at a scratch database (for example a separate Neon branch or a local Docker Postgres), never at a mode's real database.

```sh
TEST_DATABASE_URL=postgres://postgres:<password>@localhost:5432/postgres pnpm test test/repository-contract.test.ts
```
