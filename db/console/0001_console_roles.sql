-- APPLIED to verdian-ai (pcrjmlpuqsbocqfwoxod) on 13 Dec 2026 by the coordinator, after a zero-table pre-check (DEC-P07-011). This header is the record of what was applied.
-- Creates the roles table. Applied as recorded in line 1; this is the record, not a draft.
-- DPDP console: roles table (P07 module 1, DEC-P07-003).
-- Plain English: this file ONLY creates the table that holds each person's role.
-- Applied to verdian-ai on 13 Dec 2026 (DEC-P07-011). Further changes to this table need an owner-approved migration.
-- Roles: admin (manage users and settings), officer (run the DPDP work), viewer (read only).
-- Intended: a server-side check reads this table before any write (the role rules are in dpdp-app/src/lib/console-auth.ts). NOT YET: no code reads this table at head, and the database does not enforce the roles.

create table if not exists dpdp_console_roles (
  user_id     uuid primary key,
  role        text not null check (role in ('admin', 'officer', 'viewer')),
  granted_by  uuid,
  granted_at  timestamptz not null default now()
);

-- Only the service role (the backend) may write roles. Browsers never write this table.
alter table dpdp_console_roles enable row level security;
