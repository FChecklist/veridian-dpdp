-- Test database only. A stand-in for the Supabase parts that the DPDP
-- migrations rely on: the anon / authenticated / service_role roles, the
-- auth.jwt() helper (which reads the request.jwt.claims setting, as Supabase
-- does), pgcrypto in the extensions schema, and empty cron / net schemas so
-- the scheduling lines in the old migrations can run. Never run this against
-- a live project.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role app_runtime nologin;

create schema if not exists auth;
create schema if not exists extensions;
create schema if not exists cron;
create schema if not exists net;

create extension if not exists pgcrypto with schema extensions;

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

create or replace function cron.schedule(text, text, text) returns bigint
language sql as $$ select 1::bigint $$;

create or replace function cron.unschedule(bigint) returns boolean
language sql as $$ select true $$;

grant usage on schema public to anon, authenticated, service_role, app_runtime;
