-- Each user sees and changes only their own rows.
alter table profiles enable row level security;
create policy profiles_owner on profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter table projects enable row level security;
create policy projects_owner on projects for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table chunks enable row level security;
create policy chunks_owner on chunks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table bugfix_tasks enable row level security;
create policy bugfix_tasks_owner on bugfix_tasks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table interview_sessions enable row level security;
create policy interview_sessions_owner on interview_sessions for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table questions enable row level security;
create policy questions_owner on questions for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table answers enable row level security;
create policy answers_owner on answers for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table evaluations enable row level security;
create policy evaluations_owner on evaluations for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Only the service role (which bypasses RLS) uses these: no user policies.
alter table jobs enable row level security;
alter table usage enable row level security;

-- expected_fix is never readable by users. A column-level revoke has no effect while the
-- table-level select grant exists, so revoke select on the table and grant it back on
-- every other column.
revoke select on bugfix_tasks from anon, authenticated;
grant select (id, project_id, owner_id, level, file_path, symptom, buggy_code, original_code)
  on bugfix_tasks to anon, authenticated;
