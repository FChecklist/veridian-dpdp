-- 0814: the app roles may read and add consent answers, never change or remove them. Test database only.
\set ON_ERROR_STOP on
do $$
declare r text; p text;
begin
  foreach r in array array['app_runtime', 'service_role'] loop
    foreach p in array array['UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege(r, 'dpdp.consent_record', p) then
        raise exception 'ASSERT FAILED: % still has % on dpdp.consent_record', r, p;
      end if;
    end loop;
    foreach p in array array['SELECT', 'INSERT'] loop
      if not has_table_privilege(r, 'dpdp.consent_record', p) then
        raise exception 'ASSERT FAILED: % lost % on dpdp.consent_record', r, p;
      end if;
    end loop;
  end loop;
end $$;
