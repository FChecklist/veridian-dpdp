-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-004. Rollback of 0799.
-- Roll this back BEFORE 0798. Removes the functions. The new tables and columns hold records and are KEPT.
-- KEPT on purpose: the two triggers that remove a reply contact when its request is closed, and the function with which
-- the organisation reads the contacts of requests still open, so that they can be answered.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
drop function if exists public.dpdp_public_request(text, text, text, text, text, text);
drop function if exists public.dpdp_public_request_ready();
drop function if exists public.dpdp_set_public_request_key(text);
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
