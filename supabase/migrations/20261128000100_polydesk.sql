-- PolyDesk: private per-user workspaces. No wallet private keys, mnemonics or API secrets.
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default 'PolyDesk' check (char_length(name) between 1 and 80),
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  revision bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.wallets (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id text not null check (char_length(id) between 1 and 100),
  name text not null check (char_length(name) between 1 and 40),
  address text not null check (address ~ '^0x[0-9a-fA-F]{40}$'),
  signer_address text not null default '' check (signer_address = '' or signer_address ~ '^0x[0-9a-fA-F]{40}$'),
  kind text not null default 'watch' check (kind in ('watch','injected')),
  enabled boolean not null default true,
  color text not null default '#a991d5' check (color ~ '^#[0-9a-fA-F]{6}$'),
  cash numeric(30,8) not null default 0 check (cash >= 0),
  realized numeric(30,8) not null default 0,
  balance_known boolean not null default false,
  sync_error text,
  synced_at timestamptz,
  created_at timestamptz not null default now(),
  primary key(workspace_id,id)
);
create unique index wallets_unique_address on public.wallets(workspace_id,lower(address));
create table public.watchlist (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  market_id text not null,
  metadata jsonb not null check (jsonb_typeof(metadata)='object' and octet_length(metadata::text) < 2000000),
  updated_at timestamptz not null default now(),
  primary key(workspace_id, market_id)
);
create table public.positions (
  workspace_id uuid not null,
  wallet_id text not null,
  id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key(workspace_id,id),
  foreign key(workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
create index positions_wallet on public.positions(workspace_id,wallet_id);
create table public.orders (
  workspace_id uuid not null,
  wallet_id text not null,
  id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key(workspace_id,id),
  foreign key(workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
create index orders_wallet_updated on public.orders(workspace_id,wallet_id,updated_at desc);
create table public.funding_operations (
  workspace_id uuid not null,
  wallet_id text not null,
  id text not null,
  transaction_hash text not null check(transaction_hash ~ '^0x[0-9a-fA-F]{64}$'),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key(workspace_id,id),
  foreign key(workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
create table public.portfolio_snapshots (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  captured_at timestamptz not null default now(),
  equity numeric(30,8) not null check (equity >= 0),
  pnl numeric(30,8) not null,
  primary key(workspace_id,captured_at)
);
create table public.activity (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  type text not null,
  description text not null,
  status text not null default 'Completed',
  wallet_id text,
  market_id text,
  amount numeric(30,8),
  reference text
);
create index activity_workspace_time on public.activity(workspace_id,created_at desc);

-- No anonymous access. Financial tables are read-only to users, written by verified server adapters.
alter table public.workspaces enable row level security;
create policy own_workspace_select on public.workspaces for select to authenticated using(owner_id=(select auth.uid()));
revoke all on public.workspaces from anon,authenticated;
grant select on public.workspaces to authenticated;
do $$ declare tab text; begin
  foreach tab in array array['wallets','watchlist','positions','orders','funding_operations','portfolio_snapshots','activity'] loop
    execute format('alter table public.%I enable row level security', tab);
    execute format('revoke all on public.%I from anon,authenticated', tab);
    execute format('grant select on public.%I to authenticated', tab);
    execute format('create policy owner_select on public.%I for select to authenticated using (exists (select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=(select auth.uid())))',tab);
  end loop;
end $$;
grant all on public.workspaces,public.wallets,public.watchlist,public.positions,public.orders,public.funding_operations,public.portfolio_snapshots,public.activity to service_role;

create function public.get_workspace() returns jsonb language plpgsql security definer set search_path='' as $$
declare ws public.workspaces; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  insert into public.workspaces(owner_id) values(uid) on conflict(owner_id) do nothing;
  select * into strict ws from public.workspaces where owner_id=uid;
  return jsonb_build_object(
    'id',ws.id,'revision',ws.revision,'preferences',ws.preferences,
    'wallets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'tradingWalletAddress',address,'signerAddress',signer_address,'walletType',kind,'connectionStatus',case when kind='injected' then 'Connected' else 'Watching' end,'signingMode',case when kind='injected' then 'wallet' else 'none' end,'enabled',enabled,'color',color,'cash',cash,'realized',realized,'balanceKnown',balance_known,'syncedAt',synced_at,'syncError',sync_error) order by created_at,id) from public.wallets where workspace_id=ws.id),'[]'::jsonb),
    'markets',coalesce((select jsonb_agg(metadata order by updated_at desc,market_id) from public.watchlist where workspace_id=ws.id),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(payload order by updated_at desc) from public.orders where workspace_id=ws.id),'[]'::jsonb),
    'positions',coalesce((select jsonb_agg(payload) from public.positions where workspace_id=ws.id),'[]'::jsonb),
    'funding',coalesce((select jsonb_agg(payload order by created_at desc) from public.funding_operations where workspace_id=ws.id),'[]'::jsonb),
    'snapshots',coalesce((select jsonb_agg(jsonb_build_object('time',extract(epoch from captured_at)*1000,'equity',equity,'pnl',pnl) order by captured_at) from public.portfolio_snapshots where workspace_id=ws.id),'[]'::jsonb),
    'activity',coalesce((select jsonb_agg(jsonb_build_object('id',id,'time',created_at,'type',type,'description',description,'status',status,'walletId',wallet_id,'marketId',market_id,'amount',amount,'ref',reference) order by created_at desc) from (select * from public.activity where workspace_id=ws.id order by created_at desc limit 500) a),'[]'::jsonb)
  );
end $$;

create function public.save_workspace(p_document jsonb,p_expected_revision bigint) returns bigint language plpgsql security definer set search_path='' as $$
declare ws public.workspaces; wallet jsonb; market jsonb; next_preferences jsonb; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if jsonb_typeof(p_document) <> 'object' or octet_length(p_document::text) > 10000000 then raise exception 'Invalid workspace'; end if;
  if jsonb_typeof(p_document->'wallets')<>'array' or jsonb_typeof(p_document->'markets')<>'array' or jsonb_typeof(p_document->'preferences')<>'object' then raise exception 'Invalid workspace document'; end if;
  if jsonb_array_length(p_document->'wallets')>100 or jsonb_array_length(p_document->'markets')>100 then raise exception 'Workspace limit exceeded'; end if;
  select * into strict ws from public.workspaces where owner_id=uid for update;
  if ws.revision<>p_expected_revision then raise exception 'Workspace changed on another device' using errcode='40001'; end if;
  for wallet in select value from jsonb_array_elements(p_document->'wallets') loop
    -- Explicit metadata columns only. Ignore any client-supplied cash, history or secret material.
    insert into public.wallets(workspace_id,id,name,address,signer_address,kind,enabled,color)
    values(ws.id,wallet->>'id',wallet->>'name',wallet->>'tradingWalletAddress',coalesce(wallet->>'signerAddress',''),wallet->>'walletType',coalesce((wallet->>'enabled')::boolean,true),wallet->>'color')
    on conflict(workspace_id,id) do update set name=excluded.name, address=excluded.address, signer_address=excluded.signer_address,kind=excluded.kind,enabled=excluded.enabled,color=excluded.color;
  end loop;
  delete from public.wallets where workspace_id=ws.id and id not in(select value->>'id' from jsonb_array_elements(p_document->'wallets'));
  for market in select value from jsonb_array_elements(p_document->'markets') loop
    if market->>'source'<>'polymarket' then raise exception 'Only public Polymarket markets are supported'; end if;
    insert into public.watchlist(workspace_id,market_id,metadata) values(ws.id,market->>'id',market)
    on conflict(workspace_id,market_id) do update set metadata=excluded.metadata,updated_at=now();
  end loop;
  delete from public.watchlist where workspace_id=ws.id and market_id not in(select value->>'id' from jsonb_array_elements(p_document->'markets'));
  next_preferences := jsonb_build_object('settings',p_document->'preferences'->'settings','selectedWallets',p_document->'preferences'->'selectedWallets','hiddenMarkets',p_document->'preferences'->'hiddenMarkets','groups',p_document->'preferences'->'groups');
  update public.workspaces set preferences=next_preferences,revision=revision+1,updated_at=now() where id=ws.id returning revision into ws.revision;
  return ws.revision;
end $$;
revoke all on function public.get_workspace() from public,anon;
revoke all on function public.save_workspace(jsonb,bigint) from public,anon;
grant execute on function public.get_workspace(),public.save_workspace(jsonb,bigint) to authenticated;

-- Invalidation only; row access is still enforced by workspaces RLS.
alter table public.workspaces replica identity full;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  alter publication supabase_realtime add table public.workspaces;
 end if;
end $$;
