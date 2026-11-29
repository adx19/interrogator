-- The best chunks of each project for each interview topic, found at ingest by the
-- worker (the API loads no embedding model). Owner may read; only the worker writes.
create table app.topic_matches (
  id bigint generated always as identity primary key,
  project_id uuid not null references app.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  topic_id text not null,
  chunk_id bigint not null references app.chunks (id) on delete cascade,
  rank int not null check (rank between 1 and 12),
  score real not null,
  unique (project_id, topic_id, rank)
);

alter table app.topic_matches enable row level security;
create policy topic_matches_owner on app.topic_matches for select to authenticated
  using (owner_id = (select auth.uid()));
grant select on app.topic_matches to authenticated;
