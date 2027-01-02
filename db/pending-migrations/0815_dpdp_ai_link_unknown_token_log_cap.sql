-- Project DPDP. Migration 0815 (31 Dec 2026). Status: NOT APPLIED. The owner applies it after approving the PR.
--
-- What it does: public.dpdp_ai_link_log_call stops adding log rows for UNKNOWN link tokens once 1000 such rows
-- exist for the last 24 hours. Nothing else changes; rows already stored are not touched.
--
-- The body is the one in reference file 0610 with that one block added. BEFORE APPLYING: compare the live function
-- with 0610; if the live one differs, stop. Grants are kept by CREATE OR REPLACE. Safe to run again.
--
-- Rollback: db/pending-migrations/down/0815_dpdp_ai_link_unknown_token_log_cap.down.sql
\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_ai_link_log_call(p_token text, p_method text, p_path text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_l dpdp.ai_link;
  v_id text;
  v_recent integer := 0;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_hash := encode(sha256(convert_to(left(coalesce(p_token, ''), 256), 'UTF8')), 'hex');
  select l.* into v_l from dpdp.ai_link l where l.token_hash = v_hash;
  if v_l.id is not null then
    select count(*) into v_recent from dpdp.ai_link_call c
    where c.link_id = v_l.id and c.called_at > v_now - interval '60 seconds';
    update dpdp.ai_link set call_count = call_count + 1, last_used_at = v_now where id = v_l.id;
  end if;
  -- 0815: a token that matches no link is logged only while fewer than 1000 such rows exist for the last
  -- 24 hours. The log cannot be deleted from, so without this anyone could grow it without end. Calls on a
  -- real link are always logged. The call itself is still refused by the data call, as before.
  if v_l.id is null and (select count(*) from (
       select 1 from dpdp.ai_link_call c
       where c.link_id is null and c.called_at > v_now - interval '24 hours'
       limit 1000) t) >= 1000 then
    return jsonb_build_object('callId', null, 'linkId', null, 'callsLastMinute', 1, 'limitPerMinute', 120);
  end if;
  insert into dpdp.ai_link_call (link_id, org_id, method, path, called_at)
  values (v_l.id, v_l.org_id, left(coalesce(p_method, ''), 10), left(coalesce(p_path, ''), 512), v_now)
  returning id into v_id;
  return jsonb_build_object('callId', v_id, 'linkId', v_l.id, 'callsLastMinute', v_recent + 1, 'limitPerMinute', 120);
end
$$;

commit;
