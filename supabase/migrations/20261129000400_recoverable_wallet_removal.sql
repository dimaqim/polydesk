-- Remove connections from the active workspace without cascading away financial history.
alter table public.wallets add column archived_at timestamptz;
create index wallets_active on public.wallets(workspace_id) where archived_at is null;

alter function public.get_workspace() rename to get_workspace_before_archive;
revoke all on function public.get_workspace_before_archive() from public,anon,authenticated;
create function public.get_workspace() returns jsonb language plpgsql security definer set search_path='' as $$
declare document jsonb;
begin
 document:=public.get_workspace_before_archive();
 return jsonb_set(document,'{wallets}',coalesce((
  select jsonb_agg(item.value||jsonb_build_object('archived',w.archived_at is not null) order by item.ordinality)
  from jsonb_array_elements(document->'wallets') with ordinality item(value,ordinality)
  join public.wallets w on w.workspace_id=(document->>'id')::uuid and w.id=item.value->>'id'
 ),'[]'::jsonb));
end $$;
revoke all on function public.get_workspace() from public,anon;
grant execute on function public.get_workspace() to authenticated;

alter function public.save_workspace(jsonb,bigint) rename to save_workspace_before_archive;
revoke all on function public.save_workspace_before_archive(jsonb,bigint) from public,anon,authenticated;
create function public.save_workspace(p_document jsonb,p_expected_revision bigint) returns bigint language plpgsql security definer set search_path='' as $$
declare ws public.workspaces; w public.wallets; document jsonb:=p_document; items jsonb;
begin
 select * into strict ws from public.workspaces where owner_id=auth.uid() for update;
 if ws.revision<>p_expected_revision then raise exception 'Workspace changed on another device' using errcode='40001'; end if;
 if jsonb_typeof(document->'wallets')<>'array' then raise exception 'Invalid wallet list'; end if;
 items:=document->'wallets';
 for w in select * from public.wallets where workspace_id=ws.id loop
  -- Old clients and omitted rows cannot hard-delete a connection or reactivate an archive.
  if not exists(select 1 from jsonb_array_elements(items) i where i->>'id'=w.id) then
   items:=items||jsonb_build_array(jsonb_build_object('id',w.id,'name',w.name,'tradingWalletAddress',w.address,'signerAddress',w.signer_address,'walletType',w.kind,'enabled',w.enabled,'color',w.color));
  end if;
  if w.archived_at is not null then
   select jsonb_agg(case when i->>'id'=w.id then i||jsonb_build_object('tradingWalletAddress',w.address,'signerAddress',w.signer_address,'walletType',w.kind,'enabled',false) else i end)
    into items from jsonb_array_elements(items) i;
  end if;
 end loop;
 document:=jsonb_set(document,'{wallets}',items);
 return public.save_workspace_before_archive(document,p_expected_revision);
end $$;
revoke all on function public.save_workspace(jsonb,bigint) from public,anon;
grant execute on function public.save_workspace(jsonb,bigint) to authenticated;

create function public.archive_wallets(p_wallets text[],p_restore boolean default false) returns integer language plpgsql security definer set search_path='' as $$
declare ws public.workspaces; w public.wallets; changed integer:=0; prefs jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if coalesce(array_length(p_wallets,1),0) not between 1 and 100 then raise exception 'Invalid wallet list'; end if;
 select * into strict ws from public.workspaces where owner_id=auth.uid() for update;
 if exists(select 1 from unnest(p_wallets) id where not exists(select 1 from public.wallets w where w.workspace_id=ws.id and w.id=id)) then raise exception 'Wallet not found'; end if;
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
