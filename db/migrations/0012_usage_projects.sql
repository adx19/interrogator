-- How many of today's 5 new-project slots the caller has used (Pacific day), for
-- GET /usage. Reads the same counter as app.consume_project_slot, so a deleted project
-- does not give a slot back. Read only; app.usage still has no grant.
create function app.projects_today() returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select u.calls from app.usage u
     where u.scope = 'projects:' || auth.uid()
       and u.day = (pg_catalog.now() at time zone 'America/Los_Angeles')::date),
    0);
$$;

revoke execute on function app.projects_today() from public, anon;
grant execute on function app.projects_today() to authenticated;
