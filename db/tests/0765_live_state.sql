-- Test database only. Turns the post-0765 state into the LIVE shape (read 2026-12-24):
-- dpdp.token_sha256(p_plain) and trigger consent_token_protect instead of 0765's names.
\set ON_ERROR_STOP on
drop trigger consent_token_keep_hash_only on dpdp.consent_token;
drop function dpdp.consent_token_keep_hash_only();
drop function dpdp.token_sha256(text);
create function dpdp.token_sha256(p_plain text) returns text
language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(coalesce(p_plain, ''), 'UTF8')), 'hex') $$;
create function dpdp.consent_token_protect() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.token is not null then
    new.token_hash := dpdp.token_sha256(new.token);
    new.token := null;
  end if;
  return new;
end
$$;
create trigger consent_token_protect before insert or update of token on dpdp.consent_token
  for each row execute function dpdp.consent_token_protect();
