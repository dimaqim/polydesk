-- Faster workspace reads; preserve all raw financial history and existing RLS.
create or replace function public.get_workspace() returns jsonb language plpgsql security definer set search_path='' as $$
declare ws public.workspaces; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
  -- Existing users need a pure MVCC read, not an INSERT on every refresh.
  select * into ws from public.workspaces where owner_id=uid;
  if not found then
    insert into public.workspaces(owner_id) values(uid) on conflict(owner_id) do nothing;
    select * into strict ws from public.workspaces where owner_id=uid;
  end if;
  return jsonb_build_object(
    'id',ws.id,'revision',ws.revision,'preferences',ws.preferences,
    'wallets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'archived',archived_at is not null,'tradingWalletAddress',address,'signerAddress',signer_address,'walletType',kind,'connectionStatus',case when kind='injected' then 'Connected' else 'Watching' end,'signingMode',case when kind='injected' then 'wallet' else 'none' end,'enabled',enabled,'color',color,'cash',cash,'realized',realized,'balanceKnown',balance_known,'syncedAt',synced_at,'syncError',sync_error) order by created_at,id) from public.wallets where workspace_id=ws.id),'[]'::jsonb),
    'markets',coalesce((select jsonb_agg(metadata order by updated_at desc,market_id) from public.watchlist where workspace_id=ws.id),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(payload order by updated_at desc) from public.orders where workspace_id=ws.id),'[]'::jsonb),
    'positions',coalesce((select jsonb_agg(payload) from public.positions where workspace_id=ws.id),'[]'::jsonb),
    'funding',coalesce((select jsonb_agg(payload order by created_at desc) from public.funding_operations where workspace_id=ws.id),'[]'::jsonb),
    -- Keep both endpoints of every flat segment and every value change.
    -- These are original observations, not estimates. Raw history stays intact.
    'snapshots',coalesce((
      select jsonb_agg(jsonb_build_object('time',extract(epoch from captured_at)*1000,'equity',equity,'pnl',pnl) order by captured_at)
      from (
        select captured_at,equity,pnl,
          lag(equity) over series as previous_equity,
          lag(pnl) over series as previous_pnl,
          lead(equity) over series as next_equity,
          lead(pnl) over series as next_pnl
        from public.portfolio_snapshots where workspace_id=ws.id
        window series as (order by captured_at)
      ) observations
      where equity is distinct from previous_equity or pnl is distinct from previous_pnl
         or equity is distinct from next_equity or pnl is distinct from next_pnl
    ),'[]'::jsonb),
    'activity',coalesce((select jsonb_agg(jsonb_build_object('id',id,'time',created_at,'type',type,'description',description,'status',status,'walletId',wallet_id,'marketId',market_id,'amount',amount,'ref',reference) order by created_at desc) from (select * from public.activity where workspace_id=ws.id order by created_at desc limit 500) a),'[]'::jsonb)
  );
end $$;


-- All metadata and financial writers acquire the workspace before its children.
-- Previously save_workspace used workspace -> wallet, while this adapter used
-- wallet -> workspace. Concurrent autosaves and reconciliations could deadlock.
alter function public.apply_wallet_snapshot(uuid,text,numeric,numeric,jsonb,jsonb,jsonb)
  rename to apply_wallet_snapshot_before_lock_order;
revoke all on function public.apply_wallet_snapshot_before_lock_order(uuid,text,numeric,numeric,jsonb,jsonb,jsonb)
  from public,anon,authenticated,service_role;
create function public.apply_wallet_snapshot(p_workspace uuid,p_wallet text,p_cash numeric,p_realized numeric,p_positions jsonb,p_orders jsonb,p_markets jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Server only' using errcode='42501'; end if;
  perform 1 from public.workspaces where id=p_workspace for update;
  if not found then raise exception 'Unknown workspace'; end if;
  perform public.apply_wallet_snapshot_before_lock_order(p_workspace,p_wallet,p_cash,p_realized,p_positions,p_orders,p_markets);
end $$;
revoke all on function public.apply_wallet_snapshot(uuid,text,numeric,numeric,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.apply_wallet_snapshot(uuid,text,numeric,numeric,jsonb,jsonb,jsonb) to service_role;
