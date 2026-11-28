create or replace function public.keep_wallet_address() returns trigger language plpgsql set search_path='' as $$ begin
 if lower(new.address)<>lower(old.address) then raise exception 'Wallet address is immutable'; end if; return new;
end $$;

create function public.record_wallet_activity() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if tg_op='INSERT' then
  insert into public.activity(workspace_id,type,wallet_id,description) values(new.workspace_id,'Wallet Added',new.id,'Добавлен кошелёк «'||new.name||'».');
 elsif old.name<>new.name or old.enabled<>new.enabled or old.kind<>new.kind then
  insert into public.activity(workspace_id,type,wallet_id,description) values(new.workspace_id,'Wallet Updated',new.id,'Обновлены настройки кошелька «'||new.name||'».');
 end if;
 return new;
end $$;
create trigger wallet_activity after insert or update on public.wallets for each row execute function public.record_wallet_activity();
revoke all on function public.record_wallet_activity() from public,anon,authenticated;

create function public.record_order_activity() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if tg_op='INSERT' or old.payload->>'status' is distinct from new.payload->>'status' then
  insert into public.activity(workspace_id,type,wallet_id,market_id,description,status,reference)
  values(new.workspace_id,'Order',new.wallet_id,new.payload->>'marketId','Заявка Polymarket: '||coalesce(new.payload->>'status',''),coalesce(new.payload->>'status','Completed'),new.id);
 end if; return new;
end $$;
create trigger order_activity after insert or update on public.orders for each row execute function public.record_order_activity();
revoke all on function public.record_order_activity() from public,anon,authenticated;

create function public.record_funding_activity() returns trigger language plpgsql security definer set search_path='' as $$ begin
 insert into public.activity(workspace_id,type,wallet_id,description,status,amount,reference)
 values(new.workspace_id,coalesce(new.payload->>'direction','Transfer'),new.wallet_id,'Подтверждён перевод pUSD в сети Polygon.','Completed',(new.payload->>'amount')::numeric,new.transaction_hash);
 return new;
end $$;
create trigger funding_activity after insert on public.funding_operations for each row execute function public.record_funding_activity();
revoke all on function public.record_funding_activity() from public,anon,authenticated;
