-- Migration 0811 (DPDP, DP-12). Apply AFTER 0772. Status: NOT APPLIED. The owner is asked again before it is applied.
--
-- The firm that set a client up can name the client's owner, or name a different one, until an owner has accepted.
-- The earlier invitation stops working at once. Naming the same address again gives a fresh 14 days.
--
-- Rollback: db/pending-migrations/down/0811_dpdp_set_client_owner.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_set_client_owner(p_org_id text, p_owner_email text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_email text := lower(trim(coalesce(p_owner_email, '')));
  v_m dpdp.membership;
  v_t dpdp.membership;
  v_identity text;
  v_id text;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or not exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id) then
    raise exception 'Only the firm that set this client up can do this' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That does not look like an email address' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_m.org_id, 811));
  if exists (select 1 from dpdp.membership x where x.org_id = v_m.org_id and x.level = 'owner' and x.state = 'active') then
    raise exception 'The owner has already accepted, so they cannot be changed here' using errcode = '22023';
  end if;
  if (select count(*) from dpdp.membership x where x.org_id = v_m.org_id and x.level = 'owner' and x.state = 'revoked'
        and x.revoked_at > v_now - interval '24 hours') >= 5 then
    raise exception 'The owner was changed too many times today. Please try again tomorrow.' using errcode = '22023';
  end if;

  v_identity := public.dpdp__find_or_create_identity(v_email);
  select x.* into v_t from dpdp.membership x where x.org_id = v_m.org_id and x.identity_id = v_identity for update;
  if v_t.id is not null and (v_t.id = v_m.id or v_t.state = 'active') then
    raise exception 'That person is already in this organisation in another role' using errcode = '22023';
  end if;

  -- The earlier invitation stops working.
  update dpdp.membership set state = 'revoked', revoked_at = v_now
  where org_id = v_m.org_id and level = 'owner' and state = 'pending' and identity_id <> v_identity;

  if v_t.id is null then
    v_id := replace(gen_random_uuid()::text, '-', '');
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state)
    values (v_id, v_identity, v_m.org_id, 'owner', 'invited', 'pending');
  else
    v_id := v_t.id;
    update dpdp.membership set level = 'owner', state = 'pending', created_at = v_now, revoked_at = null where id = v_id;
  end if;
  update dpdp.membership set invite_state = 'queued' where id = v_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'The accountant partner', 'membership_named_in_role',
    'Invited an owner (no access until they accept), membership ' || v_id);
  return jsonb_build_object('ok', true, 'membershipId', v_id);
end
$$;

revoke all on function public.dpdp_set_client_owner(text, text) from public, anon;
grant execute on function public.dpdp_set_client_owner(text, text) to authenticated, app_runtime;

commit;
