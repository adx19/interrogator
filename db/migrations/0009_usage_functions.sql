-- The global daily LLM cap now lives in app.llm_daily_cap() (still the only place it is
-- written), so the API can show it; consume_llm_call reads it, with the same behaviour.
create function app.llm_daily_cap() returns int
language sql
immutable
set search_path = ''
as $$ select 400 $$;

create or replace function app.consume_llm_call() returns int
language sql
security definer
set search_path = ''
as $$
  insert into app.usage as u (scope, day, calls)
  values ('global', (pg_catalog.now() at time zone 'America/Los_Angeles')::date, 1)
  on conflict (scope, day) do update set calls = u.calls + 1
  where u.calls < app.llm_daily_cap()
  returning u.calls;
$$;

-- Today's global count (Pacific day) for GET /usage, without any grant on app.usage.
create function app.llm_calls_today() returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select u.calls from app.usage u
     where u.scope = 'global'
       and u.day = (pg_catalog.now() at time zone 'America/Los_Angeles')::date),
    0);
$$;

revoke execute on function app.llm_daily_cap(), app.llm_calls_today() from public, anon;
grant execute on function app.llm_daily_cap(), app.llm_calls_today() to authenticated;

-- New projects per user per Pacific day (5). Counted here rather than from app.projects,
-- so deleting a project does not give the day's slot back. Returns the new count, or
-- null when the day's 5 are used. Runs in the caller's transaction, so a project insert
-- that fails afterwards rolls the count back too.
create function app.consume_project_slot() returns int
language sql
security definer
set search_path = ''
as $$
  insert into app.usage as u (scope, day, calls)
  values ('projects:' || auth.uid(),
          (pg_catalog.now() at time zone 'America/Los_Angeles')::date, 1)
  on conflict (scope, day) do update set calls = u.calls + 1
  where u.calls < 5
  returning u.calls;
$$;

revoke execute on function app.consume_project_slot() from public, anon;
grant execute on function app.consume_project_slot() to authenticated;
