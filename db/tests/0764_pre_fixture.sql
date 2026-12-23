-- Why this file exists: P07 (DPDP), step DPDP-016, 2026-12-23.
-- Runs BEFORE migration 0764 is applied. It writes "old" data the way the app wrote it before 0764:
-- an invite link with no expiry (the column does not exist yet), an active staff member who joined
-- through it, and a client organisation whose owner was named as an ACTIVE owner who can sign.
-- The assertions at the end of 0764_invite_pending_approval.test.sql then prove that 0764 left this
-- data alone and that the old link still works, only as a request that an owner must approve.
-- All names and e-mail addresses are made-up fixtures on the reserved .test domain.
-- Test database only. It also takes a fingerprint of each old row, kept in schema zz_pre0764
-- (dropped by the assertions).
\set ON_ERROR_STOP on

create schema zz_pre0764;

insert into dpdp.organisation (id, name, slug, product) values
  ('org_old', 'Org Old Fixture', 'org-old-fixture', 'firm'),
  ('org_oldclient', 'Org Old Client Fixture', 'org-old-client-fixture', 'firm');

insert into dpdp.identity (id, primary_email) values
  ('id_oldowner', 'oldowner@fixture.test'),
  ('id_oldstaff', 'oldstaff@fixture.test'),
  ('id_oldclientowner', 'oldclientowner@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_oldowner', 'id_oldowner', 'oldowner@fixture.test', true),
  ('ie_oldstaff', 'id_oldstaff', 'oldstaff@fixture.test', true),
  ('ie_oldclientowner', 'id_oldclientowner', 'oldclientowner@fixture.test', true);

-- Old behaviour: every member is active. The client owner is active and can sign (0609 wrote it that way).
-- can_sign cannot be true on INSERT (trigger), so it is switched on afterwards, as 0609 did.
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_oldowner', 'id_oldowner', 'org_old', 'owner', 'created', 'active'),
  ('m_oldstaff', 'id_oldstaff', 'org_old', 'staff', 'invited', 'active'),
  ('m_oldclientowner', 'id_oldclientowner', 'org_oldclient', 'owner', 'invited', 'active');
update dpdp.membership set can_sign = true where id in ('m_oldowner', 'm_oldclientowner');

-- The old invite link: a code and nothing else (no expiry column yet).
insert into dpdp.org_invite (org_id, code) values ('org_old', 'OLDLINK1');

-- Fingerprints of the old rows, taken before 0764 runs. to_jsonb(row) keeps the comparison working
-- if 0764 adds columns later: only the columns that existed here are compared (see the assertions).
create table zz_pre0764.membership_before as
  select m.id, md5(to_jsonb(m)::text) as fp, to_jsonb(m) as j from dpdp.membership m where m.id in ('m_oldowner', 'm_oldstaff', 'm_oldclientowner');
create table zz_pre0764.invite_before as
  select i.org_id, i.code, i.created_at from dpdp.org_invite i where i.org_id = 'org_old';
