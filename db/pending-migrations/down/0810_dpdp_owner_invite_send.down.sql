-- Rollback of 0810.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute 'select cron.unschedule(jobid) from cron.job where jobname = ''dpdp-owner-invite''';
  end if;
end
$$;
drop function if exists public.dpdp_resend_owner_invite(text);
drop function if exists public.dpdp_owner_invite_mark(text, text);
drop function if exists public.dpdp_owner_invite_claim(text);
drop table if exists dpdp.owner_invite_send;
alter table dpdp.membership drop column if exists invite_claimed_at;
alter table dpdp.membership drop column if exists invite_attempt;
commit;
