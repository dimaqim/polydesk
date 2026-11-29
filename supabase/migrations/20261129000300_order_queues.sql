-- Public execution plans and verified observations only. No credentials or signing keys.
create table public.trade_queues (
 id uuid primary key,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 plan jsonb not null check(jsonb_typeof(plan)='object' and octet_length(plan::text)<100000),
 steps jsonb not null check(jsonb_typeof(steps)='array' and jsonb_array_length(steps) between 1 and 100),
 cursor integer not null default 0 check(cursor>=0),
 status text not null check(status in ('Running','Paused','NeedsReview','Stopping','Stopped','Completed')),
 revision bigint not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(cursor<=jsonb_array_length(steps))
);
create unique index one_unfinished_queue on public.trade_queues(workspace_id) where status not in ('Stopped','Completed');
create index trade_queues_workspace_time on public.trade_queues(workspace_id,created_at desc);
create table public.trade_queue_events (
 id bigint generated always as identity primary key,
 queue_id uuid not null references public.trade_queues(id) on delete cascade,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 revision bigint not null,
 status text not null,
 cursor integer not null,
 step jsonb,
 created_at timestamptz not null default now(),
 unique(queue_id,revision)
);
create index trade_queue_events_workspace_time on public.trade_queue_events(workspace_id,created_at desc);
alter table public.trade_queues enable row level security;
alter table public.trade_queue_events enable row level security;
revoke all on public.trade_queues,public.trade_queue_events from anon,authenticated;
grant select on public.trade_queues,public.trade_queue_events to authenticated;
grant all on public.trade_queues,public.trade_queue_events to service_role;
grant usage,select on sequence public.trade_queue_events_id_seq to service_role;
create policy owner_select on public.trade_queues for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=(select auth.uid())));
create policy owner_select on public.trade_queue_events for select to authenticated using(exists(select 1 from public.workspaces w where w.id=workspace_id and w.owner_id=(select auth.uid())));
create function public.audit_trade_queue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' then new.revision:=old.revision+1; new.updated_at:=now(); end if;
 insert into public.trade_queue_events(queue_id,workspace_id,revision,status,cursor,step)
 values(new.id,new.workspace_id,new.revision,new.status,new.cursor,new.steps->least(case when TG_OP='UPDATE' then old.cursor else new.cursor end,jsonb_array_length(new.steps)-1));
 return new;
end $$;
-- AFTER insertion for the FK, BEFORE update for the revision used by compare-and-set.
create trigger audit_trade_queue_insert after insert on public.trade_queues for each row execute function public.audit_trade_queue();
create trigger audit_trade_queue_update before update on public.trade_queues for each row execute function public.audit_trade_queue();
revoke all on function public.audit_trade_queue() from public,anon,authenticated;

create table public.trade_queue_orders (
 order_id text primary key,
 queue_id uuid not null references public.trade_queues(id) on delete cascade,
 step integer not null,
 unique(queue_id,step)
);
alter table public.trade_queue_orders enable row level security;
revoke all on public.trade_queue_orders from public,anon,authenticated;
grant all on public.trade_queue_orders to service_role;
-- Atomic compare-and-set plus verified order journal. Only the server can call it.
create function public.update_trade_queue(p_id uuid,p_revision bigint,p_status text,p_cursor integer,p_steps jsonb,p_order jsonb default null)
returns public.trade_queues language plpgsql security definer set search_path='' as $$
declare q public.trade_queues; existing public.trade_queue_orders;
begin
 select * into q from public.trade_queues where id=p_id for update;
 if not found or q.revision<>p_revision then return null; end if;
 if p_order is not null then
  select * into existing from public.trade_queue_orders where order_id=p_order->>'id';
  if found and (existing.queue_id<>q.id or existing.step<>q.cursor) then raise exception 'Order already belongs to a queue step'; end if;
  insert into public.trade_queue_orders(order_id,queue_id,step) values(p_order->>'id',q.id,q.cursor) on conflict(order_id) do nothing;
  insert into public.orders(workspace_id,wallet_id,id,payload)
   values(q.workspace_id,p_order->>'walletId',p_order->>'id',p_order)
   on conflict(workspace_id,id) do update set payload=excluded.payload,updated_at=now();
 end if;
 update public.trade_queues set status=p_status,cursor=p_cursor,steps=p_steps where id=q.id returning * into q;
 return q;
end $$;
revoke all on function public.update_trade_queue(uuid,bigint,text,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.update_trade_queue(uuid,bigint,text,integer,jsonb,jsonb) to service_role;
