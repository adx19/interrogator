-- Each user sees and changes only their own rows.
alter table app.profiles enable row level security;
create policy profiles_owner on app.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter table app.projects enable row level security;
create policy projects_owner on app.projects for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table app.chunks enable row level security;
create policy chunks_owner on app.chunks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table app.bugfix_tasks enable row level security;
create policy bugfix_tasks_owner on app.bugfix_tasks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table app.interview_sessions enable row level security;
create policy interview_sessions_owner on app.interview_sessions for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table app.questions enable row level security;
create policy questions_owner on app.questions for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table app.answers enable row level security;
create policy answers_owner on app.answers for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

alter table app.evaluations enable row level security;
create policy evaluations_owner on app.evaluations for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Only the service role (which bypasses RLS) uses these: no user policies.
alter table app.jobs enable row level security;
alter table app.usage enable row level security;

-- Grants. The app schema gets no default grants, so each role has only what is listed here.
-- The API writes these tables as the signed-in user, under the policies above.
grant usage on schema app to authenticated;
grant select, insert, update, delete
  on app.profiles, app.projects, app.interview_sessions, app.questions, app.answers,
     app.evaluations
  to authenticated;

-- Only the worker writes chunks and bug-fix tasks; users may read them, and never expected_fix.
grant select on app.chunks to authenticated;
grant select (id, project_id, owner_id, level, file_path, symptom, buggy_code, original_code)
  on app.bugfix_tasks to authenticated;

-- jobs, usage and schema_migrations: no grants to anon or authenticated.
