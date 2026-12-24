-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
-- Migration 0782 (plan steps DPDP-060, DPDP-064, DPDP-071). Apply AFTER 0781.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: a record of what the organisation decided about a register line: delete it, or move it to a link. It is a RECORD ONLY: no
-- function here deletes, reads or moves any file or data. Decisions are never changed or removed: an undo (within 24 hours) is a new row.
--
-- Rollback: db/pending-migrations/down/0782_dpdp_decision_record.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.icp_item add column if not exists disposition text;
alter table dpdp.icp_item drop constraint if exists icp_item_disposition_check;
alter table dpdp.icp_item add constraint icp_item_disposition_check check (disposition in ('delete', 'move_to_link'));
alter table dpdp.icp_item add column if not exists disposition_link text;

create table if not exists dpdp.icp_decision (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  seq bigint generated always as identity,
  org_id text not null,
  item_id text not null references dpdp.icp_item (id) on delete cascade,
  action text not null check (action in ('delete', 'move_to_link', 'undo')),
  link text,
  decided_by text not null,   -- membership id, never an address
  decided_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  undoes_id text unique
);
create index if not exists icp_decision_org_item_idx on dpdp.icp_decision (org_id, item_id, seq desc);
alter table dpdp.icp_decision enable row level security;
revoke all on table dpdp.icp_decision from public, anon, authenticated, app_runtime, service_role;

create or replace function dpdp.icp_item_json(i dpdp.icp_item, p_week date, p_child_answered boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'kind', i.kind, 'name', i.name, 'whereHeld', i.where_held, 'holderLabel', i.holder_label, 'status', i.status, 'source', i.source,
    'firstSeenWeek', to_char(i.first_seen_week, 'YYYY-MM-DD'), 'lastConfirmedWeek', to_char(i.last_confirmed_week, 'YYYY-MM-DD'),
    'principalType', i.principal_type, 'children', i.children, 'purpose', i.purpose, 'lawfulBasis', i.lawful_basis, 'sensitivity', i.sensitivity,
    'retentionDays', i.retention_days, 'retentionNote', i.retention_note, 'recipients', i.recipients,
    'disposition', i.disposition, 'dispositionLink', i.disposition_link,
    'agreementStatus', i.agreement_status, 'agreementRef', i.agreement_ref, 'agreementOn', to_char(i.agreement_on, 'YYYY-MM-DD'),
    'flags', (select coalesce(jsonb_agg(jsonb_build_object('key', f, 'text', dpdp.icp_flag_label(f))), '[]'::jsonb) from unnest(dpdp.icp_item_flags(i, p_week, p_child_answered)) f)
  )
$$;

-- The newest decision of a line that has not been undone.
create or replace function dpdp.icp_live_decision(p_item_id text)
returns dpdp.icp_decision language sql stable security definer set search_path = '' as $$
  select d.* from dpdp.icp_decision d
  where d.item_id = p_item_id and d.action <> 'undo'
    and not exists (select 1 from dpdp.icp_decision u where u.undoes_id = d.id)
  order by d.seq desc limit 1
$$;
revoke all on function dpdp.icp_live_decision(text) from public, anon, authenticated, app_runtime;

-- Only the people who see the whole organisation (owner, internal DPDP team, firm). The link is stored as text; nothing opens it.
create or replace function public.dpdp_decision_record(p_org_id text, p_item_id text, p_action text, p_link text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_i dpdp.icp_item;
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
  v_id text;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  if coalesce(p_action, '') not in ('delete', 'move_to_link') then
    raise exception 'Say delete or move to a link' using errcode = '22023';
  end if;
  if (p_action = 'delete' and v_link is not null)
     or (p_action = 'move_to_link' and (v_link is null or char_length(v_link) > 500
         or v_link !~ '^https://[^[:space:]/?#@]+([/?#][^[:space:]@]*)?$')) then
    raise exception 'Give a link that starts with https://' using errcode = '22023';
  end if;
  select i.* into v_i from dpdp.icp_item i where i.id = p_item_id and i.org_id = v_m.org_id and i.status = 'active' for update;
  if v_i.id is null then
    raise exception 'Not found in your register' using errcode = 'P0002';
  end if;
  if v_i.disposition is not distinct from p_action and v_i.disposition_link is not distinct from v_link then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;
  insert into dpdp.icp_decision (org_id, item_id, action, link, decided_by)
  values (v_m.org_id, v_i.id, p_action, v_link, v_m.id) returning id into v_id;
  update dpdp.icp_item set disposition = p_action, disposition_link = v_link where id = v_i.id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'decision_recorded',
    case p_action when 'delete' then 'Recorded a decision: delete' else 'Recorded a decision: move to a link' end);
  return jsonb_build_object('ok', true, 'changed', true, 'id', v_id);
end
$$;

-- Within 24 hours, the newest decision of a line can be undone. The first row and its History entry stay as they were.
create or replace function public.dpdp_decision_undo(p_org_id text, p_decision_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_d dpdp.icp_decision;
  v_prev dpdp.icp_decision;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  select d.* into v_d from dpdp.icp_decision d where d.id = p_decision_id and d.org_id = v_m.org_id and d.action <> 'undo';
  if v_d.id is null then
    raise exception 'Not found in your register' using errcode = 'P0002';
  end if;
  perform 1 from dpdp.icp_item i where i.id = v_d.item_id for update;
  if (dpdp.icp_live_decision(v_d.item_id)).id is distinct from v_d.id
     or v_d.decided_at <= (clock_timestamp() at time zone 'UTC') - interval '24 hours' then
    raise exception 'This can no longer be undone' using errcode = '22023';
  end if;
  insert into dpdp.icp_decision (org_id, item_id, action, decided_by, undoes_id) values (v_m.org_id, v_d.item_id, 'undo', v_m.id, v_d.id);
  v_prev := dpdp.icp_live_decision(v_d.item_id);
  update dpdp.icp_item set disposition = v_prev.action, disposition_link = v_prev.link where id = v_d.item_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'decision_undone', 'Undid a decision');
  return jsonb_build_object('ok', true);
end
$$;

-- The current decision of each line, with whether it can still be undone.
create or replace function public.dpdp_decisions(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'itemId', d.item_id, 'action', d.action, 'link', d.link,
        'decidedAt', to_char(d.decided_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'canUndo', d.decided_at > (clock_timestamp() at time zone 'UTC') - interval '24 hours') order by d.seq), '[]'::jsonb)
    from dpdp.icp_item i cross join lateral dpdp.icp_live_decision(i.id) d
    where i.org_id = v_m.org_id and i.status = 'active' and d.id is not null);
end
$$;

revoke all on function public.dpdp_decision_record(text, text, text, text) from public, anon;
revoke all on function public.dpdp_decision_undo(text, text) from public, anon;
revoke all on function public.dpdp_decisions(text) from public, anon;
grant execute on function public.dpdp_decision_record(text, text, text, text) to authenticated, app_runtime;
grant execute on function public.dpdp_decision_undo(text, text) to authenticated, app_runtime;
grant execute on function public.dpdp_decisions(text) to authenticated, app_runtime;

commit;
