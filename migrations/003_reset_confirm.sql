alter table reset_requests add column if not exists confirm_hash text;
alter table reset_requests add column if not exists expires_at timestamptz;
