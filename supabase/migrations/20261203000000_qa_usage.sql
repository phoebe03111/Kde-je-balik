-- Kde je balík? · Q&A usage for Demo mode's limits (ticket 11)
--
-- One row per question asked in Demo mode, so the per-visitor daily limit and
-- the monthly spend cap hold across serverless instances.
--
-- Never stored: the question, the answer, or the visitor's IP address. A
-- visitor is an HMAC of their IP and the day, keyed by a server secret, so
-- rows cannot be traced back to an address or linked across days.

create table qa_usage (
  id            bigint generated always as identity primary key,
  -- HMAC-SHA256 of the day and the visitor's IP, hex.
  visitor       text not null,
  -- The day and month in Europe/Prague, as YYYY-MM-DD and YYYY-MM.
  day           text not null,
  month         text not null,
  -- A question first reserves an estimate; when it finishes, the actual cost replaces it.
  cost_usd      double precision not null,
  input_tokens  integer,
  output_tokens integer,
  settled       boolean not null default false,
  asked_at      timestamptz not null default now()
);

create index qa_usage_visitor_day on qa_usage (visitor, day);
create index qa_usage_month on qa_usage (month);

alter table qa_usage enable row level security;
