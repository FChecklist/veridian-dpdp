-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261229-001   Date: 2026-12-29
-- Migration 0806. Apply AFTER 0805.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: align the AI work link's History with the app's own-rows rule (0666, 0784 dpdp_my_history). For a staff or parent link,
-- the job detail's history and the link History list now hold only the rows written by that link's own person (actor identity).
-- Organiser, host, admin and SPOC links keep their current behaviour. Only the row filters change; the function bodies are the
-- originals from 0610 (not redefined by any later migration), and signatures, security attributes and grants are unchanged.
--
-- Rollback: db/pending-migrations/down/0806_dpdp_ai_link_own_history.down.sql (restores the 0610 bodies)
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_ai_link_job(p_token text, p_job_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_row dpdp.ai_job_row;
  v_t dpdp.obligation_template;
  v_o dpdp.obligation;
  v_sent integer;
  v_actions jsonb;
  v_history jsonb;
  v_kind text;
begin
  v_l := public.dpdp__ai_link_for_token(p_token);
  select r.* into v_row from public.dpdp__ai_link_job_rows(v_l) r where r.id = p_job_id;
  if v_row.id is null then
    raise exception 'That job does not exist, or is not one this link can see' using errcode = 'P0002';
  end if;
  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  v_kind := public.dpdp__viewer_kind(v_m.id);
  select o.* into v_o from dpdp.obligation o where o.id = v_row.id;
  select t.* into v_t from dpdp.obligation_template t where t.id = v_o.template_id;
  select count(*) into v_sent from dpdp.email_action_token e where e.obligation_id = v_o.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'verb', a.verb, 'value', a.value,
    'appliedAt', to_char(a.applied_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoableUntil', to_char(a.undoable_until, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoneAt', case when a.undone_at is null then null else to_char(a.undone_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end
  ) order by a.applied_at desc), '[]'::jsonb)
  into v_actions
  from dpdp.ai_action a
  where a.obligation_id = v_o.id and a.org_id = v_m.org_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'kind', e.kind,
    'summary', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.summary, v_email) else e.summary end,
    'detail', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.detail, v_email) else e.detail end,
    'actorLabel', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.actor_label, v_email) else e.actor_label end,
    'occurredAt', to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) order by e.occurred_at desc), '[]'::jsonb)
  into v_history
  from (
    select ev.* from dpdp.event ev
    where ev.org_id = v_m.org_id and position('"' || v_t.name || '"' in ev.summary) > 0
      -- Staff and parent links see only the rows their own person wrote (same rule as dpdp_my_history, 0784).
      and (v_kind not in ('staff', 'parent') or ev.actor_identity_id = v_m.identity_id)
    order by ev.occurred_at desc
    limit 100
  ) e;

  return public.dpdp__ai_job_json(v_row) || jsonb_build_object(
    'plainText', v_t.plain_text,
    'sectionRef', v_t.section_ref,
    'proofKind', v_t.proof_kind::text,
    'roleTag', v_t.role_tag,
    'templateKey', v_t.key,
    'naReason', v_o.na_reason,
    'closedAt', case when v_o.closed_at is null then null else to_char(v_o.closed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
    'emailsSent', v_sent,
    'aiActions', v_actions,
    'history', v_history
  );
end
$$;

create or replace function public.dpdp_ai_link_history(p_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_kind text;
  v_out jsonb;
begin
  v_l := public.dpdp__ai_link_for_token(p_token);
  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  v_kind := public.dpdp__viewer_kind(v_m.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'kind', e.kind,
    'summary', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.summary, v_email) else e.summary end,
    'detail', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.detail, v_email) else e.detail end,
    'actorLabel', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.actor_label, v_email) else e.actor_label end,
    'occurredAt', to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) order by e.occurred_at desc), '[]'::jsonb)
  into v_out
  from (
    select ev.* from dpdp.event ev
    where ev.org_id = v_m.org_id
      -- Staff and parent links get their own rows only (same rule as dpdp_my_history, 0784); other viewers unchanged.
      and (v_kind not in ('staff', 'parent') or ev.actor_identity_id = v_m.identity_id)
    order by ev.occurred_at desc
    limit 500
  ) e;
  return v_out;
end
$$;

-- Same privileges as 0610: service_role and app_runtime only.
revoke all on function public.dpdp_ai_link_job(text, text) from public, anon, authenticated;
revoke all on function public.dpdp_ai_link_history(text) from public, anon, authenticated;
grant execute on function public.dpdp_ai_link_job(text, text) to service_role, app_runtime;
grant execute on function public.dpdp_ai_link_history(text) to service_role, app_runtime;

commit;
