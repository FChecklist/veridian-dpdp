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
