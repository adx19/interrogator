-- Counts from the ingest file filter, shown in the UI.
alter table app.projects
  add column files_kept int not null default 0,
  add column files_skipped int not null default 0,
  add column secret_files_skipped int not null default 0,
  add column secrets_redacted int not null default 0;
