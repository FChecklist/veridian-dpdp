-- Test database only. After 0765 up and down ran on the live-like state: nothing changed.
-- Then it puts 0765's own names back (the next apply of 0765 recreates them).
\set ON_ERROR_STOP on
do $$ begin
  if exists (select 1 from pg_trigger where tgrelid = 'dpdp.consent_token'::regclass and tgname = 'consent_token_keep_hash_only') then
    raise exception 'ASSERT FAILED: 0765 added its trigger on top of the live one';
  end if;
  if (select proargnames[1] from pg_proc where oid = 'dpdp.token_sha256(text)'::regprocedure) <> 'p_plain' then
    raise exception 'ASSERT FAILED: 0765 changed the live dpdp.token_sha256';
  end if;
  if (select count(*) from pg_proc where oid in ('public.dpdp_parent_consent(text,text)'::regprocedure, 'public.dpdp_parent_consent_preview(text)'::regprocedure)
      and prosrc like '%t.token_hash = dpdp.token_sha256(%') <> 2 then
    raise exception 'ASSERT FAILED: the hash readers were replaced by down/0765';
  end if;
end $$;
drop trigger consent_token_protect on dpdp.consent_token;
drop function dpdp.consent_token_protect();
drop function dpdp.token_sha256(text);
