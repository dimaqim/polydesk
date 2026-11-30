-- Only encrypted CLOB delegation; no owner private key or withdrawal authority.
create table public.trading_session_vault (
  workspace_id uuid not null,
  wallet_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  address text not null,
  owner_address text not null,
  session_address text not null,
  valid_until timestamptz not null,
  ciphertext text not null check (octet_length(ciphertext) < 12000),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, wallet_id),
  foreign key (workspace_id, wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
alter table public.trading_session_vault enable row level security;
revoke all on public.trading_session_vault from public, anon, authenticated;
grant all on public.trading_session_vault to service_role;
