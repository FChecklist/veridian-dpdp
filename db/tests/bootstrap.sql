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

-- Supabase Storage stand-in: the payment-proof bucket and its policies
-- (0658, 0722) only need these tables and the foldername helper.
create schema if not exists storage;

create table if not exists storage.buckets (
  id text primary key,
  name text,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table storage.objects enable row level security;

create or replace function storage.foldername(name text) returns text[]
language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;

-- Supabase Vault stand-in: the timer functions (0606, 0608) read secrets from
-- vault.decrypted_secrets. Test database only; it holds no secrets.
create schema if not exists vault;

create table if not exists vault.decrypted_secrets (
  id uuid primary key default gen_random_uuid(),
  name text,
  description text,
  secret text,
  decrypted_secret text
);

-- The payout migration refuses to run without a 32+ character vault secret.
-- This value is a fixed TEST placeholder for the empty CI database, not a key.
insert into vault.decrypted_secrets (name, description, secret, decrypted_secret)
values ('dpdp_payout_key', 'CI test placeholder', 'ci-placeholder', 'ci-test-placeholder-not-a-real-key-000000');
