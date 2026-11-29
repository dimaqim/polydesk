-- Public account proofs and bridge journals only. No API/private keys.
create table public.wallet_connections (
 workspace_id uuid not null,
 wallet_id text not null,
 address text not null check(address ~ '^0x[0-9a-fA-F]{40}$'),
 signer_address text not null check(signer_address ~ '^0x[0-9a-fA-F]{40}$'),
 wallet_type smallint not null check(wallet_type in (1,2,3)),
 verified_at timestamptz not null default now(),
 primary key(workspace_id,wallet_id),
 foreign key(workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
create table public.bridge_transfers (
 id uuid primary key,
 workspace_id uuid not null,
 wallet_id text not null,
 source_address text not null check(source_address ~ '^0x[0-9a-fA-F]{40}$'),
 trading_address text not null check(trading_address ~ '^0x[0-9a-fA-F]{40}$'),
 bridge_address text not null check(bridge_address ~ '^0x[0-9a-fA-F]{40}$'),
 chain_id integer not null check(chain_id in (1,137,42161,8453)),
 token_address text not null,
 amount_base_units text not null check(amount_base_units ~ '^[1-9][0-9]{0,30}$'),
 quote jsonb not null,
 transaction_hash text check(transaction_hash ~ '^0x[0-9a-fA-F]{64}$'),
 status text not null default 'Prepared' check(status in ('Prepared','Submitted','SourceConfirmed','Completed','Failed')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
create unique index bridge_source_transaction on public.bridge_transfers(chain_id,lower(transaction_hash)) where transaction_hash is not null;
create index bridge_workspace_created on public.bridge_transfers(workspace_id,created_at desc);
do $$ declare tab text; begin
 foreach tab in array array['wallet_connections','bridge_transfers'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from anon,authenticated',tab);
  execute format('grant select on public.%I to authenticated',tab);
  execute format('grant all on public.%I to service_role',tab);
  execute format('create policy owner_select on public.%I for select to authenticated using (exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=(select auth.uid())))',tab);
 end loop;
end $$;
