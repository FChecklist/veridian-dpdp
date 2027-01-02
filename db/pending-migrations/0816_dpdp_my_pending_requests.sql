-- Project DPDP. Migration 0816 (31 Dec 2026). Apply AFTER 0764. Status: NOT APPLIED. The owner applies it after
-- approving the PR.
--
-- What it does: adds public.dpdp_my_pending_requests(), which tells the signed-in person only how many join requests
-- of their own are still waiting. No organisation name or other data is returned.
--
-- Why: the "waiting for approval" screen showed only in the sign-in that used the invite code. A later sign-in
-- offered to open a new organisation instead, although the request was still waiting.
--
-- Until this is applied the app behaves as before. Safe to run again.
-- Rollback: db/pending-migrations/down/0816_dpdp_my_pending_requests.down.sql
\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_my_pending_requests()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_identity text := public.dpdp__caller_identity_id();
  v_n integer := 0;
begin
  if v_identity is not null then
    -- Owner invitations have their own list (dpdp_my_pending_owner_invites) and are not counted here.
    select count(*) into v_n from dpdp.membership m
    where m.identity_id = v_identity and m.state = 'pending' and m.level <> 'owner';
  end if;
  return jsonb_build_object('waiting', v_n);
end
$$;

revoke all on function public.dpdp_my_pending_requests() from public, anon;
grant execute on function public.dpdp_my_pending_requests() to authenticated, app_runtime;

commit;
