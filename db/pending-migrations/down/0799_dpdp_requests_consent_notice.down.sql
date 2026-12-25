-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-004. Rollback of 0799.
-- Removes the functions and triggers. The new tables and columns hold records and are KEPT.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
drop trigger if exists grievance_drop_reply_contact on dpdp.grievance;
drop trigger if exists rights_request_drop_reply_contact on dpdp.rights_request;
drop function if exists dpdp.drop_reply_contact();
drop function if exists public.dpdp_public_request(text, text, text, text, text, text);
drop function if exists public.dpdp_public_request_ready();
drop function if exists public.dpdp_set_public_request_key(text);
drop function if exists public.dpdp_icp_reply_contacts(text);
drop function if exists public.dpdp_consent_campaign_create(text, jsonb);
drop function if exists public.dpdp_consent_campaign_approve(text, text);
drop function if exists public.dpdp_consent_links_issue(text, text, text[]);
drop function if exists public.dpdp_consent_campaigns(text);
drop function if exists public.dpdp_notice_state(text);
drop function if exists public.dpdp_notice_read(text, text);
drop function if exists public.dpdp_timer_notice_due(text);
drop function if exists dpdp.latest_notice(text);
drop function if exists dpdp.is_contact(text);
commit;
