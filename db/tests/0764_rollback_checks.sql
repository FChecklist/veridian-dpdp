-- Run after the 0764 rollback (full mode only, after 0764_rollback_fixture.sql).
-- Checks:
--   1. every function 0764 added is gone, and the expiry column is gone;
--   2. the expired code from the fixture is gone, so it no longer joins;
--   3. the live code from the fixture joins as an ACTIVE member (the old join).
do $$
declare
  v_sig text;
begin
  foreach v_sig in array array[
    'public.dpdp_list_pending_members(text)',
    'public.dpdp_approve_member(text, text)',
    'public.dpdp_decline_member(text, text)',
    'public.dpdp_revoke_org_invite(text)',
    'public.dpdp_my_pending_owner_invites()',
    'public.dpdp_accept_owner_invite(text)',
    'public.dpdp_withdraw_owner_invite(text, text)',
    'public.dpdp_invite_owner(text, text)',
    'public.dpdp_timer_live_invite_code(text)'
  ] loop
    if to_regprocedure(v_sig) is not null then
      raise exception 'ASSERT FAILED: rollback left % in place', v_sig;
    end if;
  end loop;
  if exists (select 1 from information_schema.columns
             where table_schema = 'dpdp' and table_name = 'org_invite' and column_name = 'expires_at') then
    raise exception 'ASSERT FAILED: rollback left dpdp.org_invite.expires_at in place';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'dpdp' and table_name = 'org_invite' and column_name = 'revoked_at') then
    raise exception 'ASSERT FAILED: rollback left dpdp.org_invite.revoked_at in place';
  end if;
end
$$;

-- 2. The expired code must be refused (22023, "not valid") after the rollback.
do $$
declare
  v_refused boolean := false;
begin
  perform set_config('request.jwt.claims', '{"email":"rb-revoked@x.test"}', false);
  begin
    perform public.dpdp_join_org_via_invite('REVOKED1');
  exception when sqlstate '22023' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT FAILED: an expired or revoked code still joins after the rollback';
  end if;
end
$$;

-- 3. The live code joins, and the old join makes an ACTIVE membership.
do $$
declare
  v_state text;
begin
  perform set_config('request.jwt.claims', '{"email":"rb-live@x.test"}', false);
  perform public.dpdp_join_org_via_invite('LIVEROLL');
  select m.state into v_state
  from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'rb-live@x.test' and m.org_id = 'org_rb2';
  if v_state is distinct from 'active' then
    raise exception 'ASSERT FAILED: after the rollback a live code should join as active, got %', v_state;
  end if;
end
$$;
