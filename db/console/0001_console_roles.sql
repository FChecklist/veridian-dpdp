-- NOT APPLIED. Owner step: apply with owner approval after a backup. This file changes no live database by itself.
-- DEC-P07-004: the row-level-security line below is accepted as part of this table definition (safe by default).
-- DPDP console: roles table (P07 module 1, DEC-P07-003).
-- Plain English: this file ONLY creates the table that holds each person's role.
-- It is NOT applied to any database. Applying it to the live database is an
-- OWNER-ONLY step (live database write). Build and test against the mock / CI database.
-- Roles: admin (manage users and settings), officer (run the DPDP work), viewer (read only).
-- Server-side only: the backend checks this table on every write (see dpdp-app/src/lib/console-auth.ts).

create table if not exists dpdp_console_roles (
  user_id     uuid primary key,
  role        text not null check (role in ('admin', 'officer', 'viewer')),
  granted_by  uuid,
  granted_at  timestamptz not null default now()
);

-- Only the service role (the backend) may write roles. Browsers never write this table.
alter table dpdp_console_roles enable row level security;
