-- Config files (Dockerfiles, compose files, CI workflows, package.json, pyproject.toml)
-- are stored as chunks of kind "config".
alter table app.chunks drop constraint chunks_kind_check;
alter table app.chunks add constraint chunks_kind_check
  check (kind in ('function', 'class', 'method', 'readme', 'file_summary', 'config'));
