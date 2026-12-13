-- APPLIED to verdian-ai (pcrjmlpuqsbocqfwoxod) on 13 Dec 2026 by the coordinator, after a zero-table pre-check (DEC-P07-011). This header is the record of what was applied.
-- Creates the tables the sign-in store adapter (dpdp-app/src/lib/console-signin-store.ts) uses. This was a DRAFT until the application recorded in line 1; that line is the record.
-- Plain English: the sign-in TOKEN is stored as a hash only; email ADDRESSES are stored as plain text (address_key and exact_address); requests and failures are kept per address for the rate limit and
-- the lock; audit lines hold a kind, a hashed actor and a time. Nothing here holds a token or a raw address
-- in an audit line.
-- No workflow runs this file: the coordinator applied it once by hand (DEC-P07-011). A test checks that no workflow reads db/console.
-- ROLE REQUIREMENT (owner): row level security is enabled and NOT forced, and no policies are defined. The sign-in
-- store must connect as a role with BYPASSRLS (for example the Supabase service role); the code checks rolbypassrls = true and refuses every other role, table owner included. Any other
-- role sees zero rows on read and is refused when it tries to write, which would make the lock silently inert.
-- No browser role may write these tables.

create table if not exists console_signin_links (
  id              text primary key,
  address_key     text not null,
  exact_address   text not null,
  token_hash      text not null unique,
  issued_at_ms    bigint not null,
  used            boolean not null default false
);

create table if not exists console_signin_requests (
  id           bigserial primary key,
  address_key  text not null,
  at_ms        bigint not null
);
create index if not exists console_signin_requests_key_at on console_signin_requests (address_key, at_ms);

create table if not exists console_signin_failures (
  id           bigserial primary key,
  address_key  text not null,
  at_ms        bigint not null
);
create index if not exists console_signin_failures_key_at on console_signin_failures (address_key, at_ms);

create table if not exists console_audit_events (
  id       bigserial primary key,
  kind     text not null,
  actor    text not null,
  at_ms    bigint not null
);

alter table console_signin_links enable row level security;
alter table console_signin_requests enable row level security;
alter table console_signin_failures enable row level security;
alter table console_audit_events enable row level security;
