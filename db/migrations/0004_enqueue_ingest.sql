-- Lets a signed-in user queue ingestion of their own project without any grant on app.jobs.
-- Runs as the function's owner, so it checks ownership itself; the empty search_path
-- means every name below is schema-qualified and can't be swapped by the caller.
create function app.enqueue_ingest(project_id uuid) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_id bigint;
begin
  if not exists (
    select 1 from app.projects p
    where p.id = enqueue_ingest.project_id and p.owner_id = auth.uid()
  ) then
    raise exception 'project not found' using errcode = 'insufficient_privilege';
  end if;

  insert into app.jobs (kind, payload)
  values ('ingest', jsonb_build_object('project_id', enqueue_ingest.project_id))
  returning id into job_id;

  return job_id;
end;
$$;

-- Functions are executable by everyone by default: allow only authenticated.
revoke execute on function app.enqueue_ingest(uuid) from public, anon;
grant execute on function app.enqueue_ingest(uuid) to authenticated;
