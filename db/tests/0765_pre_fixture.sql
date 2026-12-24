-- Fixture for the 0765 and 0769 assertions. Runs BEFORE 0765 and 0769 are applied, so the
-- rows below are "old" rows: a consent link that still holds its plain token, as the old writer left it.
\set ON_ERROR_STOP on
insert into dpdp.organisation (id, name, slug, product) values ('org_tok', 'Org Tok', 'org-tok', 'firm');
insert into dpdp.principal_group (id, org_id, label) values ('grp_tok', 'org_tok', 'Parents');
insert into dpdp.notice_version (id, org_id, doc_kind, version, released_on, effective_from, state)
  values ('nv_tok', 'org_tok', 'privacy_notice', '1', current_date, now(), 'live');
insert into dpdp.consent_campaign (id, org_id, group_id, notice_version_id) values ('camp_tok', 'org_tok', 'grp_tok', 'nv_tok');
insert into dpdp.consent_token (id, campaign_id, token, contact_hash, expires_at)
  values ('tok_legacy', 'camp_tok', 'legacy-raw-token-aaaa', 'ch1', now() + interval '10 days');

-- DPDP-014 (2026-12-23): two "old" grievances, written before 0769, so the assertions can prove 0769's backfill
-- sets the 30-day target on existing rows and leaves the 90-day statutory date (officer_due_at) alone.
--   gr_old1: arrival date known (received 2026-01-01; statutory 90-day date 2026-04-01, as 0762 writes it)
--   gr_old2: arrival date unknown (received_at empty, as older grievances are); no target can be worked out
-- officer_target_at does not exist yet at this point (0769 adds it), so it is not named here.
-- Names are made-up fixtures. A fingerprint of each row is kept in schema zz_pre0769 (dropped by the assertions).
insert into dpdp.grievance (id, org_id, ref, summary, tier, officer_due_at, state, received_at) values
  ('gr_old1', 'org_tok', 'GR-OLD00001', 'Old grievance with a known arrival date', 1, timestamp '2026-04-01 00:00', 'open', timestamp '2026-01-01 00:00'),
  ('gr_old2', 'org_tok', 'GR-OLD00002', 'Old grievance with no arrival date', 1, timestamp '2026-05-05 00:00', 'open', null);
create schema zz_pre0769;
create table zz_pre0769.before as
  select g.id, g.org_id, g.ref, g.summary, g.tier, g.officer_due_at, g.state, g.received_at from dpdp.grievance g where g.id in ('gr_old1', 'gr_old2');
