-- Reconciliation is a verified read; unchanged venue data must not rewrite the catalog.
create or replace function public.apply_wallet_snapshot(p_workspace uuid,p_wallet text,p_cash numeric,p_realized numeric,p_positions jsonb,p_orders jsonb,p_markets jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; total_equity numeric; total_pnl numeric; last_snapshot public.portfolio_snapshots;
begin
 if auth.role() <> 'service_role' then raise exception 'Server only' using errcode='42501'; end if;
 perform 1 from public.workspaces where id=p_workspace for update;
 if not found then raise exception 'Unknown workspace'; end if;
 perform 1 from public.wallets where workspace_id=p_workspace and id=p_wallet for update;
 if not found then raise exception 'Unknown wallet'; end if;
 if p_cash<0 or jsonb_typeof(p_positions)<>'array' or jsonb_typeof(p_orders)<>'array' then raise exception 'Invalid snapshot'; end if;
 for item in select value from jsonb_array_elements(p_markets) loop
   insert into public.watchlist(workspace_id,market_id,metadata) values(p_workspace,item->>'id',item)
   on conflict(workspace_id,market_id) do update set metadata=excluded.metadata,updated_at=now()
   where watchlist.metadata is distinct from excluded.metadata;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_positions) p where p->>'walletId' is distinct from p_wallet) then raise exception 'Wrong wallet'; end if;
 if (select coalesce(jsonb_agg(payload order by id),'[]'::jsonb) from public.positions where workspace_id=p_workspace and wallet_id=p_wallet)
    is distinct from (select coalesce(jsonb_agg(p order by p->>'id'),'[]'::jsonb) from jsonb_array_elements(p_positions) p) then
 delete from public.positions where workspace_id=p_workspace and wallet_id=p_wallet;
 for item in select value from jsonb_array_elements(p_positions) loop
   if item->>'walletId'<>p_wallet then raise exception 'Wrong wallet'; end if;
   insert into public.positions(workspace_id,wallet_id,id,payload) values(p_workspace,p_wallet,item->>'id',item);
 end loop;
 end if;
 for item in select value from jsonb_array_elements(p_orders) loop
   if item->>'walletId'<>p_wallet then raise exception 'Wrong wallet'; end if;
   insert into public.orders(workspace_id,wallet_id,id,payload) values(p_workspace,p_wallet,item->>'id',item)
   on conflict(workspace_id,id) do update set payload=excluded.payload,updated_at=now()
   where orders.payload is distinct from excluded.payload;
 end loop;
 update public.wallets set cash=p_cash,realized=p_realized,balance_known=true,synced_at=now(),sync_error=null where workspace_id=p_workspace and id=p_wallet;
 if not exists(select 1 from public.wallets where workspace_id=p_workspace and not balance_known) then
   select coalesce(sum(cash),0),coalesce(sum(realized),0) into total_equity,total_pnl from public.wallets where workspace_id=p_workspace;
   select total_equity+coalesce(sum((p.payload->>'quantity')::numeric*(o->>'price')::numeric),0),total_pnl+coalesce(sum((p.payload->>'quantity')::numeric*((o->>'price')::numeric-(p.payload->>'averageEntry')::numeric)),0)
   into total_equity,total_pnl from public.positions p join public.watchlist m on m.workspace_id=p.workspace_id and m.market_id=p.payload->>'marketId'
   cross join lateral jsonb_array_elements(m.metadata->'outcomes') o
   where p.workspace_id=p_workspace and p.payload->>'status'='Open' and o->>'id'=p.payload->>'outcomeId';
   select * into last_snapshot from public.portfolio_snapshots where workspace_id=p_workspace order by captured_at desc limit 1;
   -- Record every actual value change, or a one-minute heartbeat when unchanged.
   -- Existing observations are never deleted or rewritten.
   if last_snapshot.captured_at is null or last_snapshot.equity is distinct from total_equity or last_snapshot.pnl is distinct from total_pnl
      or last_snapshot.captured_at<now()-interval '1 minute' then
     insert into public.portfolio_snapshots(workspace_id,equity,pnl) values(p_workspace,total_equity,total_pnl);
   end if;
 end if;
 update public.workspaces set updated_at=now() where id=p_workspace;
end $$;
revoke all on function public.apply_wallet_snapshot(uuid,text,numeric,numeric,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.apply_wallet_snapshot(uuid,text,numeric,numeric,jsonb,jsonb,jsonb) to service_role;

-- The canonical adapter now contains the lock order; the private wrapper is unused.
drop function public.apply_wallet_snapshot_before_lock_order(uuid,text,numeric,numeric,jsonb,jsonb,jsonb);
