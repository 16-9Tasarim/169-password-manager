create table users (
  id text primary key,
  email text unique not null,
  kdf_salt text not null,
  server_salt text not null,
  auth_hash text not null,
  recovery_hash text not null,
  public_key text not null,
  enc_priv text not null,
  rec_priv text not null,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  is_demo boolean not null default false,
  display_label text,
  avatar_color text not null default 'emerald',
  alternate_email text,
  created_at timestamptz not null default now()
);

create table sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  user_agent text,
  vault_locked boolean not null default true
);

create table login_attempts (
  id bigserial primary key,
  bucket text not null,
  success boolean not null,
  created_at timestamptz not null default now()
);

create index login_attempts_bucket_idx on login_attempts (bucket, created_at desc);

create table server_kv (
  key text primary key,
  value text not null
);

create table teams (
  id text primary key,
  name text not null,
  created_by text not null references users(id),
  created_at timestamptz not null default now()
);

create table team_members (
  team_id text not null references teams(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'member')),
  primary key (team_id, user_id)
);

create table vault_items (
  id text primary key,
  owner_id text not null references users(id) on delete cascade,
  team_id text references teams(id) on delete set null,
  iv text not null,
  ct text not null,
  wraps text not null,
  expires_on text,
  created_by text not null,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  revision int not null default 1
);

create index vault_items_owner_idx on vault_items (owner_id);

create table item_acl (
  item_id text not null references vault_items(id) on delete cascade,
  email text not null,
  permission text not null check (permission in ('view', 'edit')),
  source text not null check (source in ('owner', 'share', 'emergency')),
  primary key (item_id, email)
);

create index item_acl_email_idx on item_acl (email);

create table item_revisions (
  id text primary key,
  item_id text not null references vault_items(id) on delete cascade,
  iv text not null,
  ct text not null,
  wraps text not null,
  revision int not null,
  updated_at timestamptz not null,
  updated_by text not null
);

create table user_blobs (
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  iv text not null,
  ct text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);

create table reset_requests (
  id text primary key,
  team_id text references teams(id) on delete cascade,
  email text not null,
  new_public_key text not null,
  new_kdf_salt text not null,
  new_auth_hash text not null,
  new_server_salt text not null,
  new_recovery_hash text not null,
  new_enc_priv text not null,
  new_rec_priv text not null,
  status text not null check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);

create table emergency_contacts (
  id text primary key,
  owner_id text not null references users(id) on delete cascade,
  contact_email text not null,
  wait_hours int not null check (wait_hours in (24, 168, 720)),
  status text not null check (status in ('active', 'requested', 'released', 'revoked')),
  requested_at timestamptz,
  approve_after timestamptz,
  created_at timestamptz not null default now()
);

create table emergency_seals (
  contact_row_id text not null references emergency_contacts(id) on delete cascade,
  item_id text not null references vault_items(id) on delete cascade,
  wrapped_key text not null,
  primary key (contact_row_id, item_id)
);

create table snapshots (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  label text,
  created_at timestamptz not null default now(),
  payload text not null,
  bytes int not null default 0,
  changes int not null default 0
);

create table audit_events (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  event_type text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index audit_user_idx on audit_events (user_id, created_at desc);

create table handoffs (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  code_hash text not null unique,
  iv text not null,
  ct text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
