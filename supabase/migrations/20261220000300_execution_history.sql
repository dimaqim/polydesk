-- Only server-verified public venue trades are archived. Never treat these as orders.
create table public.venue_executions (
  workspace_id uuid not null,
  wallet_id text not null,
  id text not null,
  transaction_hash text not null check (transaction_hash ~ '^0x[0-9a-f]{64}$'),
  asset_id text not null,
  event_slug text not null,
  sport text not null check (sport in ('cs2','dota','other')),
  market text not null,
  outcome text not null,
  side text not null check (side in ('BUY','SELL')),
  quantity numeric not null check (quantity > 0),
  price numeric not null check (price between 0 and 1),
  executed_at timestamptz not null,
  primary key (workspace_id,wallet_id,id),
  foreign key (workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);
create index venue_executions_time on public.venue_executions (workspace_id,executed_at desc);
create index venue_executions_wallet_time on public.venue_executions (workspace_id,wallet_id,executed_at desc);
create index venue_executions_event on public.venue_executions (workspace_id,event_slug,executed_at desc);

create table public.venue_history_progress (
  workspace_id uuid not null,
  wallet_id text not null,
  anchor timestamptz not null,
  cursor text,
  state text not null check (state in ('loading','complete','limited')),
  primary key (workspace_id,wallet_id),
  foreign key (workspace_id,wallet_id) references public.wallets(workspace_id,id) on delete cascade
);

do $$ declare tab text; begin
  foreach tab in array array['venue_executions','venue_history_progress'] loop
    execute format('alter table public.%I enable row level security', tab);
    execute format('revoke all on public.%I from public,anon,authenticated', tab);
    execute format('grant select on public.%I to authenticated', tab);
    execute format('grant all on public.%I to service_role', tab);
    execute format('create policy owner_select on public.%I for select to authenticated using (exists (select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=(select auth.uid())))',tab);
  end loop;
end $$;

create function public.archive_venue_history(p_workspace uuid, p_executions jsonb, p_progress jsonb)
returns integer language plpgsql set search_path='' as $$
declare inserted integer;
begin
  insert into public.venue_executions
    (workspace_id,wallet_id,id,transaction_hash,asset_id,event_slug,sport,market,outcome,side,quantity,price,executed_at)
  select p_workspace,r.wallet_id,r.id,r.transaction_hash,r.asset_id,r.event_slug,r.sport,r.market,r.outcome,r.side,r.quantity,r.price,r.executed_at
  from jsonb_to_recordset(p_executions) r(wallet_id text,id text,transaction_hash text,asset_id text,event_slug text,sport text,market text,outcome text,side text,quantity numeric,price numeric,executed_at timestamptz)
  where not exists (
    select 1 from public.venue_executions e
    where e.workspace_id=p_workspace and e.wallet_id=r.wallet_id and e.id=r.id
  )
  on conflict do nothing;
  get diagnostics inserted = row_count;

  -- An older concurrent response must never move a checkpoint backwards.
  with progress as (
    select * from jsonb_to_recordset(p_progress) r(wallet_id text,anchor timestamptz,previous_cursor text,cursor text,state text)
  ), advanced as (
    update public.venue_history_progress checkpoint
    set cursor=p.cursor, state=p.state
    from progress p
    where checkpoint.workspace_id=p_workspace and checkpoint.wallet_id=p.wallet_id
      and checkpoint.anchor=p.anchor and checkpoint.state='loading'
      and checkpoint.cursor is not distinct from p.previous_cursor
    returning checkpoint.wallet_id
  )
  insert into public.venue_history_progress (workspace_id,wallet_id,anchor,cursor,state)
  select p_workspace,p.wallet_id,p.anchor,p.cursor,p.state
  from progress p where p.previous_cursor is null
    and not exists (select 1 from advanced a where a.wallet_id=p.wallet_id)
  on conflict do nothing;
  return inserted;
end $$;
revoke all on function public.archive_venue_history(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.archive_venue_history(uuid,jsonb,jsonb) to service_role;

create function public.execution_sync_accounts()
returns table (id text,name text,address text,workspace_id uuid,latest timestamptz,anchor timestamptz,cursor text,state text)
language sql stable set search_path='' as $$
  select w.id,w.name,w.address,w.workspace_id,head.executed_at,p.anchor,p.cursor,p.state
  from public.wallets w
  left join public.venue_history_progress p on (p.workspace_id,p.wallet_id)=(w.workspace_id,w.id)
  left join lateral (
    select e.executed_at from public.venue_executions e
    where (e.workspace_id,e.wallet_id)=(w.workspace_id,w.id)
    order by e.executed_at desc limit 1
  ) head on true
  where w.workspace_id=(select ws.id from public.workspaces ws where ws.owner_id=(select auth.uid()))
    and w.archived_at is null
  order by w.id
$$;
revoke all on function public.execution_sync_accounts() from public,anon;
grant execute on function public.execution_sync_accounts() to authenticated;

create function public.execution_statistics(p_from date,p_to date,p_bucket text,p_wallet text,p_sport text,p_side text)
returns table (bucket text,sport text,side text,executions bigint,turnover numeric)
language sql stable set search_path='' as $$
  select to_char(
    date_trunc(case when p_bucket in ('hour','day','week','month') then p_bucket else 'day' end,
      e.executed_at at time zone 'Europe/Kyiv'), 'YYYY-MM-DD"T"HH24:MI'
  ), e.sport, e.side, count(*), sum(e.quantity*e.price)
  from public.venue_executions e
  where e.workspace_id=(select w.id from public.workspaces w where w.owner_id=(select auth.uid()))
    and e.executed_at >= (p_from::timestamp at time zone 'Europe/Kyiv')
    and e.executed_at < ((p_to+1)::timestamp at time zone 'Europe/Kyiv')
    and (p_wallet is null or e.wallet_id=p_wallet)
    and (p_sport is null or e.sport=p_sport)
    and (p_side is null or e.side=p_side)
  group by 1,2,3
  order by 1,2,3
$$;
revoke all on function public.execution_statistics(date,date,text,text,text,text) from public,anon;
grant execute on function public.execution_statistics(date,date,text,text,text,text) to authenticated;

-- Use the actual fill notional when reported. Open limit orders use their limit notional.
create function public.known_order_amount(p jsonb) returns numeric
language sql immutable set search_path='' as $$
  select case
    when (p->>'filled')::numeric > 0 and (p->>'averagePrice')::numeric > 0
      then (p->>'filled')::numeric*(p->>'averagePrice')::numeric
    when p->>'type'='Limit' and (p->>'price')::numeric > 0 and (p->>'quantity')::numeric > 0
      then (p->>'price')::numeric*(p->>'quantity')::numeric
  end
$$;
revoke all on function public.known_order_amount(jsonb) from public,anon,authenticated;

create or replace function public.record_order_activity() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or old.payload->>'status' is distinct from new.payload->>'status' then
    insert into public.activity(workspace_id,type,wallet_id,market_id,description,status,amount,reference)
    values(new.workspace_id,'Order',new.wallet_id,new.payload->>'marketId',
      'Заявка Polymarket: '||coalesce(new.payload->>'status',''),
      coalesce(new.payload->>'status','Completed'),public.known_order_amount(new.payload),new.id);
  elsif public.known_order_amount(old.payload) is null and public.known_order_amount(new.payload) is not null then
    update public.activity a set amount=public.known_order_amount(new.payload)
    where a.id=(select e.id from public.activity e
      where e.workspace_id=new.workspace_id and e.wallet_id=new.wallet_id and e.reference=new.id
        and e.type='Order' and e.status=new.payload->>'status'
      order by e.created_at desc limit 1) and a.amount is null;
  end if;
  return new;
end $$;

-- Backfill only matching statuses so a later partial fill isn't shown as an earlier event amount.
update public.activity a set amount=public.known_order_amount(o.payload)
from public.orders o
where a.workspace_id=o.workspace_id and a.wallet_id=o.wallet_id and a.reference=o.id
  and a.type='Order' and a.status=o.payload->>'status' and a.amount is null
  and public.known_order_amount(o.payload) is not null;
