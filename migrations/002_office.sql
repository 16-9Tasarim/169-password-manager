alter table users add column if not exists role text not null default 'member';
alter table users add column if not exists account_kind text not null default 'personal';
alter table users add column if not exists disabled boolean not null default false;

create table if not exists office_settings (
  id int primary key,
  restrict_signup boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into office_settings (id, restrict_signup)
values (1, true)
on conflict (id) do nothing;

create table if not exists account_invites (
  id text primary key,
  email text unique not null,
  role text not null,
  account_kind text not null,
  disabled boolean not null default false,
  created_by text,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

insert into account_invites (id, email, role, account_kind, created_by)
values
  ('seed-owner', 'owner@example.com', 'admin', 'personal', 'seed'),
  ('seed-office1', 'office1@example.com', 'admin', 'office', 'seed'),
  ('seed-member', 'member@example.com', 'member', 'personal', 'seed'),
  ('seed-office2', 'office2@example.com', 'admin', 'office', 'seed')
on conflict (email) do update set
  role = excluded.role,
  account_kind = excluded.account_kind;

update users set role = 'admin', account_kind = 'personal', plan = 'pro'
where email = 'owner@example.com';

update users set role = 'admin', account_kind = 'office', plan = 'pro'
where email in ('office1@example.com', 'office2@example.com');

update users set role = 'member', account_kind = 'personal', plan = 'pro'
where email = 'member@example.com';

update users set plan = 'pro';
update users set role = 'member' where role = 'employee';
