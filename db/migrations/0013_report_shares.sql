-- Sharing a finished report by link. Only the SHA-256 of the link's token is stored; the
-- token itself is shown once, when the share is made.
create table app.report_shares (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references app.interview_sessions (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- One active share per session; after revoking, a new one may be made.
create unique index report_shares_one_active
  on app.report_shares (session_id) where revoked_at is null;

alter table app.report_shares enable row level security;

create policy report_shares_select on app.report_shares for select to authenticated
  using (owner_id = (select auth.uid()));

-- Only the owner, and only for their own session that is finished with a verdict.
create policy report_shares_insert on app.report_shares for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from app.interview_sessions s
      where s.id = session_id
        and s.owner_id = (select auth.uid())
        and s.status = 'completed'
        and s.verdict is not null
    )
  );

-- Revoking is the only change allowed, and it cannot be undone.
create policy report_shares_revoke on app.report_shares for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and revoked_at is not null);

grant select, insert on app.report_shares to authenticated;
grant update (revoked_at) on app.report_shares to authenticated;

-- What the public link shows, for an active token hash; null for an unknown or revoked one
-- (the same answer for both). It returns only the fields below: no code chunks, file paths,
-- bug-fix code or judge quotes, repo URL, project name, email or ids. The bug-fix question
-- is left out of the answers; only its four scores are returned, as "bugfix".
-- Runs as its owner and is callable by no user role: the API calls it on its login role.
create function app.shared_report(token_hash bytea) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'role', s.role,
    'level', s.level,
    'date', (s.completed_at at time zone 'UTC')::date,
    'verdict', s.verdict,
    'verdict_reason', s.verdict_reason,
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', q.position,
        'kind', q.kind,
        'topic', q.topic,
        'question', q.text,
        'answer', a.text,
        'scores', jsonb_build_object(
          'correctness', e.scores -> 'correctness',
          'specificity', e.scores -> 'specificity',
          'trade_offs', e.scores -> 'trade_offs',
          'failure_modes', e.scores -> 'failure_modes'),
        'reasons', jsonb_build_object(
          'correctness', e.rationale -> 'correctness' -> 'reason',
          'specificity', e.rationale -> 'specificity' -> 'reason',
          'trade_offs', e.rationale -> 'trade_offs' -> 'reason',
          'failure_modes', e.rationale -> 'failure_modes' -> 'reason'),
        'flagged', e.flagged) order by q.position)
      from app.questions q
      join app.answers a on a.question_id = q.id
      join app.evaluations e on e.answer_id = a.id
      where q.session_id = s.id and q.kind <> 'bugfix'), '[]'::jsonb),
    'bugfix', (
      select jsonb_build_object(
        'correctness', e.scores -> 'correctness',
        'specificity', e.scores -> 'specificity',
        'trade_offs', e.scores -> 'trade_offs',
        'failure_modes', e.scores -> 'failure_modes')
      from app.questions q
      join app.answers a on a.question_id = q.id
      join app.evaluations e on e.answer_id = a.id
      where q.session_id = s.id and q.kind = 'bugfix'
      limit 1)
  )
  from app.report_shares r
  join app.interview_sessions s on s.id = r.session_id
  where r.token_hash = shared_report.token_hash
    and r.revoked_at is null
    and s.status = 'completed'
    and s.verdict is not null;
$$;

revoke execute on function app.shared_report(bytea) from public, anon, authenticated;
