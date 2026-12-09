-- 0001_init_extensions_helpers.sql
-- Extensions and the shared updated_at trigger function.
--
-- All of THIS project's tables and enum types are prefixed `heyme_` so they are
-- clearly separable from other tables already in the Supabase project.
--
-- NOTE: the SECURITY DEFINER authorization helpers (app_is_org_member, etc.)
-- live in 0004_rls.sql, defined AFTER the tables they read exist — a `language
-- sql` function is validated at creation, so it cannot forward-reference a table
-- created in a later migration.
--
-- Design note: the Express backend talks to Postgres with the Supabase
-- SERVICE ROLE key, which bypasses RLS. Server-side authorization in Express is
-- therefore the FIRST line of defence. RLS is the SECOND, defence-in-depth layer
-- that protects against any direct client access with the anon/authenticated key.

create extension if not exists pgcrypto;      -- gen_random_uuid()
create extension if not exists vector;         -- pgvector, 512-d face embeddings

-- Keep updated_at honest on any table that has the column.
create or replace function app_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
