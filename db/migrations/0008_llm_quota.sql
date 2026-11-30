-- Counts one LLM call against the global daily cap without any grant on app.usage.
-- The day is the Pacific day, because Gemini's free quota resets at midnight Pacific.
-- One statement: the upsert locks the day's row, so concurrent callers queue on it and
-- each sees the count the previous one committed. Returns the new count, or null when
-- the cap is reached. The cap (400) lives only here; change it with a new migration.
create function app.consume_llm_call() returns int
language sql
security definer
set search_path = ''
as $$
  insert into app.usage as u (scope, day, calls)
  values ('global', (pg_catalog.now() at time zone 'America/Los_Angeles')::date, 1)
  on conflict (scope, day) do update set calls = u.calls + 1
  where u.calls < 400
  returning u.calls;
$$;

-- Functions are executable by everyone by default: allow only authenticated.
revoke execute on function app.consume_llm_call() from public, anon;
grant execute on function app.consume_llm_call() to authenticated;
