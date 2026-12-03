-- Kde je balík? · initial schema (ticket 10)
--
-- The repository stores facts, not Orders (ADR 0001): one row per email with
-- its message id (the Source) and the sanitised extraction. Orders, Items,
-- Parcels, Events and the Review queue are rebuilt from these rows by the
-- core's projection, so they have no tables of their own. Alongside the facts
-- sit the three things only the person sets: Collected ticks, Review queue
-- decisions, and the Ignore list (ADR 0003).
--
-- Never stored: email bodies, senders, subjects, or any credential.
--
-- Times are kept as the ISO 8601 text the core produced, so they round-trip
-- exactly (a timestamptz would rewrite the offset).
--
-- Row level security is on with no policies: the Supabase Data API (anon and
-- authenticated keys) can read nothing. The app connects as the table owner
-- over a direct Postgres connection, which RLS does not restrict.

create table facts (
  message_id  text primary key,
  received_at text not null,
  extraction  jsonb not null,
  seq         bigint generated always as identity
);

create table collected (
  merchant_order_number text primary key,
  at                    text not null
);

create table review_decisions (
  item_id               text primary key,
  action                text not null check (action in ('track', 'remove', 'attach')),
  -- Set only for an attach: the tracked Order the Unmatched parcel belongs to.
  merchant_order_number text,
  at                    text not null,
  check ((action = 'attach') = (merchant_order_number is not null))
);

create table ignore_list (
  kind  text not null check (kind in ('sender', 'merchant')),
  value text not null,
  seq   bigint generated always as identity,
  primary key (kind, value)
);

alter table facts            enable row level security;
alter table collected        enable row level security;
alter table review_decisions enable row level security;
alter table ignore_list      enable row level security;
