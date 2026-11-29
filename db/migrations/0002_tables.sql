-- All tables live in the private schema app, which Supabase's REST API does not expose.
create schema if not exists app;

create table app.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

create table app.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  source_type text not null check (source_type in ('github', 'zip')),
  source_url text,
  storage_path text,
  commit_sha text,
  version int not null default 1,
  status text not null default 'queued'
    check (status in ('queued', 'fetching', 'parsing', 'embedding', 'ready', 'failed')),
  error text,
  created_at timestamptz not null default now()
);

create index projects_owner_created_idx on app.projects (owner_id, created_at desc);

create table app.chunks (
  id bigint generated always as identity primary key,
  project_id uuid not null references app.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  file_path text not null,
  symbol text,
  kind text not null check (kind in ('function', 'class', 'method', 'readme', 'file_summary')),
  start_line int not null,
  end_line int not null,
  language text not null,
  content text not null,
  embedding extensions.vector(384) not null,
  tsv tsvector generated always as (
    to_tsvector('english', coalesce(symbol, '') || ' ' || content)
  ) stored
);

create index chunks_embedding_idx on app.chunks using hnsw (embedding extensions.vector_cosine_ops);
create index chunks_tsv_idx on app.chunks using gin (tsv);
create index chunks_project_idx on app.chunks (project_id);

create table app.bugfix_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references app.projects (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  level text not null check (level in ('intern', 'junior', 'mid', 'senior')),
  file_path text not null,
  symptom text not null,
  buggy_code text not null,
  original_code text not null,
  expected_fix text not null,
  unique (project_id, level)
);

create table app.interview_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references app.projects (id) on delete cascade,
  role text not null check (role in ('backend', 'frontend', 'fullstack', 'devops')),
  level text not null check (level in ('intern', 'junior', 'mid', 'senior')),
  status text not null default 'active' check (status in ('active', 'completed', 'abandoned')),
  bugfix_task_id uuid references app.bugfix_tasks (id) on delete set null,
  last_activity_at timestamptz not null default now(),
  verdict text check (verdict in ('pass', 'waitlist', 'fail')),
  verdict_reason text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table app.questions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references app.interview_sessions (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  position int not null,
  parent_id uuid references app.questions (id) on delete cascade,
  kind text not null check (kind in ('standard', 'follow_up', 'twist', 'bugfix')),
  topic text not null,
  text text not null,
  cited_chunk_ids bigint[] not null default '{}',
  bugfix_task_id uuid references app.bugfix_tasks (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (session_id, position)
);

create table app.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null unique references app.questions (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  text text not null check (char_length(text) <= 20000),
  submitted_at timestamptz not null default now()
);

create table app.evaluations (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null unique references app.answers (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  scores jsonb not null,
  rationale jsonb not null,
  judge_model text not null,
  flagged boolean not null default false,
  created_at timestamptz not null default now()
);

create table app.jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts int not null default 0,
  max_attempts int not null default 3,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now()
);

create index jobs_queued_run_after_idx on app.jobs (run_after) where status = 'queued';

create table app.usage (
  scope text not null,
  day date not null,
  calls int not null default 0,
  primary key (scope, day)
);
