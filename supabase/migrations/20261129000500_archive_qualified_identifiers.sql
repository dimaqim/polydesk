-- Qualify the requested ID and avoid a PL/pgSQL record/table-alias collision.
create or replace function public.archive_wallets(p_wallets text[],p_restore boolean default false) returns integer language plpgsql security definer set search_path='' as $$
declare ws public.workspaces; w public.wallets; changed integer:=0; prefs jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if coalesce(array_length(p_wallets,1),0) not between 1 and 100 then raise exception 'Invalid wallet list'; end if;
 select * into strict ws from public.workspaces where owner_id=auth.uid() for update;
 if exists(select 1 from unnest(p_wallets) as target_id(wallet_id) where not exists(select 1 from public.wallets existing_wallet where existing_wallet.workspace_id=ws.id and existing_wallet.id=target_id.wallet_id)) then raise exception 'Wallet not found'; end if;
 if not p_restore then
  if exists(select 1 from public.orders o where o.workspace_id=ws.id and o.wallet_id=any(p_wallets) and (o.payload->>'active')::boolean)
   or exists(select 1 from public.positions p where p.workspace_id=ws.id and p.wallet_id=any(p_wallets) and p.payload->>'status'='Open' and (p.payload->>'quantity')::numeric>0)
   or exists(select 1 from public.bridge_transfers b where b.workspace_id=ws.id and b.wallet_id=any(p_wallets) and b.status in ('Authorizing','Submitted','SourceConfirmed'))
   or exists(select 1 from public.trade_queues q cross join lateral jsonb_array_elements(q.steps) s where q.workspace_id=ws.id and q.status not in ('Stopped','Completed') and s->>'walletId'=any(p_wallets))
  then raise exception 'Active operations prevent removing a wallet' using errcode='P0002'; end if;
 end if;
 for w in select * from public.wallets where workspace_id=ws.id and id=any(p_wallets) loop
  if (p_restore and w.archived_at is not null) or (not p_restore and w.archived_at is null) then
   update public.wallets set archived_at=case when p_restore then null else now() end,enabled=false where workspace_id=ws.id and id=w.id;
   insert into public.activity(workspace_id,type,description,status,wallet_id)
    values(ws.id,case when p_restore then 'Wallet Restored' else 'Wallet Removed' end,w.name||case when p_restore then ' · подключение восстановлено' else ' · подключение удалено, история сохранена' end,'Completed',w.id);
   changed:=changed+1;
  end if;
 end loop;
 prefs:=ws.preferences;
 prefs:=jsonb_set(prefs,'{selectedWallets}',coalesce((select jsonb_agg(v) from jsonb_array_elements(coalesce(prefs->'selectedWallets','[]'::jsonb)) v where v#>>'{}'<>all(p_wallets)),'[]'::jsonb));
 prefs:=jsonb_set(prefs,'{groups}',coalesce((select jsonb_agg(g||jsonb_build_object('wallets',coalesce((select jsonb_agg(v) from jsonb_array_elements(g->'wallets') v where v#>>'{}'<>all(p_wallets)),'[]'::jsonb))) from jsonb_array_elements(coalesce(prefs->'groups','[]'::jsonb)) g),'[]'::jsonb));
 update public.workspaces set preferences=prefs,revision=revision+1,updated_at=now() where id=ws.id;
 return changed;
end $$;
revoke all on function public.archive_wallets(text[],boolean) from public,anon;
grant execute on function public.archive_wallets(text[],boolean) to authenticated;
