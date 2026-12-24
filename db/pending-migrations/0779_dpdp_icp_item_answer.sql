-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-002   Date: 2026-12-24
-- Migration 0779 (plan steps DPDP-051, DPDP-053). Apply AFTER 0778.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: each person answers, for the data sets and systems in the register, "do I hold it, and where".
-- A person can only write their own answer: no function takes a member id. The people who see the whole organisation
-- can read everyone's answers. The table itself has row level security on and no grant.
--
-- Rollback: db/pending-migrations/down/0779_dpdp_icp_item_answer.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create table if not exists dpdp.icp_item_answer (
  item_id text not null references dpdp.icp_item (id) on delete cascade,
  membership_id text not null references dpdp.membership (id) on delete cascade,
  holds boolean not null,
  where_text text check (where_text is null or (char_length(where_text) <= 160 and dpdp.icp_not_contact(where_text))),
  answered_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  primary key (item_id, membership_id)
);
alter table dpdp.icp_item_answer enable row level security;
revoke all on table dpdp.icp_item_answer from public, anon, authenticated, app_runtime;

-- The one definition of a relevant line: an active data set or system (things a person can hold).
create or replace function dpdp.answer_items(p_org_id text, p_membership_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'holds', a.holds, 'whereText', a.where_text)
      order by lower(i.name), i.id), '[]'::jsonb)
  from dpdp.icp_item i
  left join dpdp.icp_item_answer a on a.item_id = i.id and a.membership_id = p_membership_id
  where i.org_id = p_org_id and i.status = 'active' and i.kind in ('data_set', 'system')
$$;
revoke all on function dpdp.answer_items(text, text) from public, anon, authenticated, app_runtime;

-- The one writer, used by the signed-in page (below) and the e-mail link page (0780). One History row per submit.
-- Every entry must name a relevant line of the member's own organisation; otherwise nothing is written.
create or replace function dpdp.save_item_answers(m dpdp.membership, p_answers jsonb)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_a jsonb;
  v_where text;
  v_n integer := 0;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) not between 1 and 500 then
    raise exception 'That is not an answer this link can record.' using errcode = '22023';
  end if;
  for v_a in select * from jsonb_array_elements(p_answers) loop
    v_where := nullif(btrim(coalesce(v_a ->> 'where', '')), '');
    if jsonb_typeof(v_a -> 'holds') is distinct from 'boolean' or char_length(v_where) > 160 or not dpdp.icp_not_contact(v_where)
       or not exists (select 1 from dpdp.icp_item i where i.id = v_a ->> 'itemId' and i.org_id = m.org_id
                      and i.status = 'active' and i.kind in ('data_set', 'system')) then
      raise exception 'That is not an answer this link can record.' using errcode = '22023';
    end if;
    insert into dpdp.icp_item_answer (item_id, membership_id, holds, where_text)
    values (v_a ->> 'itemId', m.id, (v_a ->> 'holds')::boolean, v_where)
    on conflict (item_id, membership_id) do update
      set holds = excluded.holds, where_text = excluded.where_text, answered_at = (clock_timestamp() at time zone 'UTC');
    v_n := v_n + 1;
  end loop;
  -- The History row carries counts only: no line name, no free text, no address.
  perform public.dpdp__append_event(m.org_id, m.identity_id, dpdp.icp_actor_label(m), 'register_answered',
    'Answered ' || v_n || ' line(s) of the register');
  return v_n;
end
$$;
revoke all on function dpdp.save_item_answers(dpdp.membership, jsonb) from public, anon, authenticated, app_runtime;

-- The caller's own membership, or a refusal. A parent is not a member of the team and is refused.
create or replace function dpdp.answer_member(p_org_id text)
returns dpdp.membership language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, false);
  if public.dpdp__viewer_kind(v_m.id) = 'parent' then
    raise exception 'Organisation not found' using errcode = 'P0002';
  end if;
  return v_m;
end
$$;
revoke all on function dpdp.answer_member(text) from public, anon, authenticated, app_runtime;

create or replace function public.dpdp_answers_mine(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := dpdp.answer_member(p_org_id);
  return dpdp.answer_items(v_m.org_id, v_m.id);
end
$$;

create or replace function public.dpdp_answers_submit(p_org_id text, p_answers jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := dpdp.answer_member(p_org_id);
  return jsonb_build_object('ok', true, 'saved', dpdp.save_item_answers(v_m, p_answers));
end
$$;

-- Everyone's answers, for the people who see the whole organisation. Members are named by id, never by address.
create or replace function public.dpdp_answers_all(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  return (select coalesce(jsonb_agg(jsonb_build_object('itemId', i.id, 'name', i.name, 'membershipId', a.membership_id,
        'holds', a.holds, 'whereText', a.where_text) order by lower(i.name), a.membership_id), '[]'::jsonb)
    from dpdp.icp_item_answer a join dpdp.icp_item i on i.id = a.item_id
    where i.org_id = v_m.org_id and i.status = 'active');
end
$$;

revoke all on function public.dpdp_answers_mine(text) from public, anon;
revoke all on function public.dpdp_answers_submit(text, jsonb) from public, anon;
revoke all on function public.dpdp_answers_all(text) from public, anon;
grant execute on function public.dpdp_answers_mine(text) to authenticated, app_runtime;
grant execute on function public.dpdp_answers_submit(text, jsonb) to authenticated, app_runtime;
grant execute on function public.dpdp_answers_all(text) to authenticated, app_runtime;

commit;
