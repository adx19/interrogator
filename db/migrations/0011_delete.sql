-- Deleting a project, and asking for the account to be deleted. Both run as the
-- function's owner (users have no grant on app.jobs) and check the caller themselves; the
-- empty search_path means every name below is schema-qualified.

-- One pending account deletion per user, whatever happens at the API.
create unique index jobs_one_pending_account_deletion
  on app.jobs ((payload ->> 'user_id'))
  where kind = 'delete_account' and status in ('queued', 'running');

-- Deletes the caller's project (its chunks, bug-fix tasks, sessions, answers and scores
-- go with it through the foreign keys) and its waiting or finished jobs. A running job
-- is left to the worker, which will fail it. A zip upload is removed from Storage by the
-- worker, which holds the service key, so that is queued here. false: no such project.
create function app.delete_project(project_id uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  deleted_id uuid;
  path text;
begin
  delete from app.projects p
  where p.id = delete_project.project_id and p.owner_id = auth.uid()
  returning p.id, p.storage_path into deleted_id, path;

  if deleted_id is null then
    return false;
  end if;

  delete from app.jobs j
  where j.kind = 'ingest'
    and j.payload ->> 'project_id' = delete_project.project_id::text
    and j.status <> 'running';

  if path is not null then
    insert into app.jobs (kind, payload)
    values ('delete_upload', jsonb_build_object('storage_path', path));
  end if;
  return true;
end;
$$;

-- Records that the caller wants their account deleted; the worker, which holds the
-- service key, does it. true: recorded now. false: one is already waiting.
create function app.request_account_deletion() returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_id bigint;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;

  insert into app.jobs (kind, payload)
  values ('delete_account', jsonb_build_object('user_id', auth.uid()))
  on conflict ((payload ->> 'user_id'))
    where kind = 'delete_account' and status in ('queued', 'running')
  do nothing
  returning id into job_id;

  return job_id is not null;
end;
$$;

revoke execute on function app.delete_project(uuid) from public, anon;
revoke execute on function app.request_account_deletion() from public, anon;
grant execute on function app.delete_project(uuid) to authenticated;
grant execute on function app.request_account_deletion() to authenticated;
