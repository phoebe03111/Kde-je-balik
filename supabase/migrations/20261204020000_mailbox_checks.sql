-- Kde je balík? · Mailbox checks (ticket 13). Personal mode only.
--
-- One row per ingest run of Personal mode, by the daily job or by hand, so the
-- app can show when the mailbox was last checked and how it went, and the next
-- run knows which days to cover. Counts, times and a short error line only:
-- never a subject, sender or body.

create table mailbox_checks (
  id          bigint generated always as identity primary key,
  trigger     text not null check (trigger in ('scheduled', 'manual')),
  started_at  timestamptz not null,
  -- Null while the check runs, or if its process died mid-run.
  finished_at timestamptz,
  outcome     text check (outcome in ('ok', 'partial', 'over_limit', 'failed')),
  read        integer not null default 0,
  failed      integer not null default 0,
  waiting     integer not null default 0,
  cost_usd    double precision,
  error       text,
  check ((finished_at is null) = (outcome is null))
);

create index mailbox_checks_started_at on mailbox_checks (started_at desc);

alter table mailbox_checks enable row level security;
