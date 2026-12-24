-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
-- Migration 0776 (plan steps DPDP-032, DPDP-034). Apply AFTER 0775.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: a client keeps the text of its own DPDP policy. Every save is a NEW row in dpdp.notice_version
-- (doc_kind 'dpdp_policy'), so an older text is never overwritten, and each save writes one History row.
-- Who may read or save it: an active owner of the organisation, or the member who set it up (the accountant firm).
--
-- Rollback: db/pending-migrations/down/0776_dpdp_policy_text.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

-- One shared role rule for 0776 to 0778, so the three cannot drift apart. Staff are refused.
create or replace function dpdp.page_editor(p_org_id text)
returns dpdp.membership
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if p_org_id is null or v_m.id is null or not (v_m.level = 'owner'
      or exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id)) then
    raise exception 'Only an owner of this organisation can change this' using errcode = '42501';
  end if;
  return v_m;
end
$$;
revoke all on function dpdp.page_editor(text) from public, anon, authenticated, app_runtime;

create or replace function public.dpdp_save_policy(p_org_id text, p_text text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_text text := btrim(coalesce(p_text, ''), E' \t\r\n');
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_no integer;
begin
  v_m := dpdp.page_editor(p_org_id);
  if char_length(v_text) < 20 or char_length(v_text) > 50000 then
    raise exception 'The policy text must be 20 to 50000 characters' using errcode = '22023';
  end if;
  -- Two saves at the same moment must not take the same version number.
  perform 1 from dpdp.organisation o where o.id = v_m.org_id for update;
  select count(*) + 1 into v_no from dpdp.notice_version n where n.org_id = v_m.org_id and n.doc_kind = 'dpdp_policy';
  insert into dpdp.notice_version (id, org_id, doc_kind, version, released_on, effective_from, state, body_text)
  values (replace(gen_random_uuid()::text, '-', ''), v_m.org_id, 'dpdp_policy', v_no::text, v_now::date, v_now, 'saved', v_text);
  -- The History row carries no text and no address: only the version number.
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'Owner' else 'CA firm' end,
    'policy_saved', 'Saved version ' || v_no || ' of the DPDP policy text');
  return jsonb_build_object('ok', true, 'version', v_no);
end
$$;
revoke all on function public.dpdp_save_policy(text, text) from public, anon;
grant execute on function public.dpdp_save_policy(text, text) to authenticated, app_runtime;

-- The current text and the list of saved versions, for the editor screen.
create or replace function public.dpdp_policy_state(p_org_id text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
begin
  v_m := dpdp.page_editor(p_org_id);
  return jsonb_build_object(
    'text', coalesce((select n.body_text from dpdp.notice_version n where n.org_id = v_m.org_id and n.doc_kind = 'dpdp_policy'
                      order by n.version::int desc limit 1), ''),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('version', n.version::int, 'savedOn', n.released_on) order by n.version::int desc)
                          from dpdp.notice_version n where n.org_id = v_m.org_id and n.doc_kind = 'dpdp_policy'), '[]'::jsonb));
end
$$;
revoke all on function public.dpdp_policy_state(text) from public, anon;
grant execute on function public.dpdp_policy_state(text) to authenticated, app_runtime;

commit;
