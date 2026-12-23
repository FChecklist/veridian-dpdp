-- Test database only. A stand-in for the Supabase parts that the DPDP
-- migrations rely on: the anon / authenticated / service_role roles, the
-- auth.jwt() helper (which reads the request.jwt.claims setting, as Supabase
-- does), pgcrypto in the extensions schema, a recording stand-in for pg_cron's
-- schedule / alter_job / cron.job (nothing runs on a schedule), and an empty net
-- schema, so the scheduling lines in the old migrations can run. Never run this
-- against a live project.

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

-- DPDP-010 (2026-12-23): the cron stub now RECORDS jobs, as pg_cron does, so a test can read the
-- schedule strings back and 0767 (cron.alter_job) can run. Nothing is ever executed on a schedule:
-- there is no scheduler here, only the cron.job table. Columns follow pg_cron's cron.job.
create table if not exists cron.job (
  jobid    bigserial primary key,
  schedule text not null,
  command  text not null,
  database text not null default current_database(),
  username text not null default current_user,
  active   boolean not null default true,
  jobname  text unique
);

-- cron.schedule(name, schedule, command) upserts by name, like the real one.
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint
language plpgsql as $$
declare
  v_id bigint;
begin
  insert into cron.job as j (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning j.jobid into v_id;
  return v_id;
end
$$;

-- Same parameter names as pg_cron's cron.alter_job, because 0767 calls it with named arguments.
-- Only the schedule and command can change here. A job id that does not exist is an error, as in pg_cron.
create or replace function cron.alter_job(
  job_id bigint, schedule text default null, command text default null,
  database text default null, username text default null, active boolean default null
) returns void
language plpgsql as $$
begin
  if job_id is null or not exists (select 1 from cron.job j where j.jobid = job_id) then
    raise exception 'could not find valid entry for job %', job_id;
  end if;
  update cron.job j
     set schedule = coalesce(alter_job.schedule, j.schedule),
         command  = coalesce(alter_job.command, j.command),
         active   = coalesce(alter_job.active, j.active)
   where j.jobid = alter_job.job_id;
end
$$;

create or replace function cron.unschedule(job_id bigint) returns boolean
language plpgsql as $$
begin
  delete from cron.job j where j.jobid = unschedule.job_id;
  return found;
end
$$;

create or replace function cron.unschedule(job_name text) returns boolean
language plpgsql as $$
begin
  delete from cron.job j where j.jobname = unschedule.job_name;
  return found;
end
$$;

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
