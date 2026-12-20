-- Run after the 0764 rollback: the functions and the column it added must be gone.
do $$
begin
  if to_regprocedure('public.dpdp_approve_member(text, text)') is not null then
    raise exception 'rollback left public.dpdp_approve_member(text, text) in place';
  end if;
  if to_regprocedure('public.dpdp_accept_owner_invite(text)') is not null then
    raise exception 'rollback left public.dpdp_accept_owner_invite(text) in place';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'dpdp' and table_name = 'org_invite' and column_name = 'expires_at') then
    raise exception 'rollback left dpdp.org_invite.expires_at in place';
  end if;
end
$$;
