-- Account preferences, kept on the existing profile row. The owner-only policy and the
-- table grants from 0003 already cover the new columns.
alter table app.profiles
  add column theme text not null default 'system'
    check (theme in ('light', 'dark', 'system')),
  add column default_role text
    check (default_role in ('backend', 'frontend', 'fullstack', 'devops')),
  add column default_level text
    check (default_level in ('intern', 'junior', 'mid', 'senior'));
