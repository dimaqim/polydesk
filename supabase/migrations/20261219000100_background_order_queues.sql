-- Durable server execution. Public queue rows never contain signed payloads or credentials.
alter table public.trade_queues add column execution text not null default 'browser' check(execution in ('browser','server'));
alter table public.trade_queues add column last_error text;
alter table public.trade_queues add column checked_at timestamptz;
create table public.trade_queue_workers (
 queue_id uuid primary key references public.trade_queues(id) on delete cascade,
 lease_owner uuid,
 lease_until timestamptz not null default '-infinity',
 next_run_at timestamptz not null default now()
);
create table public.trade_queue_submissions (
 queue_id uuid not null references public.trade_queues(id) on delete cascade,
 step integer not null check(step>=0),
 order_id text not null unique,
 ciphertext text not null check(octet_length(ciphertext)<20000),
 signer text not null,
 post_attempts integer not null default 0,
 last_posted_at timestamptz,
 created_at timestamptz not null default now(),
 primary key(queue_id,step)
);
alter table public.trade_queue_workers enable row level security;
alter table public.trade_queue_submissions enable row level security;
revoke all on public.trade_queue_workers,public.trade_queue_submissions from public,anon,authenticated;
grant all on public.trade_queue_workers,public.trade_queue_submissions to service_role;

create function public.lease_background_queue(p_worker uuid,p_id uuid default null) returns public.trade_queues
language plpgsql security definer set search_path='' as $$
declare q public.trade_queues;
begin
 insert into public.trade_queue_workers(queue_id)
 select id from public.trade_queues where execution='server' and status not in ('Stopped','Completed') on conflict do nothing;
 select t.* into q from public.trade_queues t join public.trade_queue_workers w on w.queue_id=t.id
 where t.execution='server' and t.status not in ('Stopped','Completed')
 and (p_id is null or t.id=p_id) and w.lease_until<now() and (p_id is not null or w.next_run_at<=now())
 and (p_id is not null or t.status in ('Running','Stopping') or t.steps->t.cursor->>'status' in ('Submitting','Uncertain','Open','Partial','Settling'))
 order by w.next_run_at,t.created_at for update of w skip locked limit 1;
 if not found then return null; end if;
 update public.trade_queue_workers set lease_owner=p_worker,lease_until=now()+interval '75 seconds' where queue_id=q.id;
 return q;
end $$;
create function public.release_background_queue(p_id uuid,p_worker uuid,p_delay integer default 10,p_error text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.trade_queue_workers set lease_owner=null,lease_until='-infinity',next_run_at=now()+make_interval(secs=>greatest(2,least(p_delay,300))) where queue_id=p_id and lease_owner=p_worker;
 if found then update public.trade_queues set last_error=left(p_error,500),checked_at=now() where id=p_id; end if;
end $$;
create function public.prepare_background_submission(p_id uuid,p_worker uuid,p_revision bigint,p_order_id text,p_ciphertext text,p_signer text)
returns public.trade_queues language plpgsql security definer set search_path='' as $$
declare q public.trade_queues; next_steps jsonb;
begin
 perform 1 from public.trade_queue_workers where queue_id=p_id and lease_owner=p_worker and lease_until>now() for update;
 if not found then return null; end if;
 select * into q from public.trade_queues where id=p_id for update;
 if q.execution<>'server' or q.status<>'Running' or q.revision<>p_revision or q.steps->q.cursor->>'status'<>'Ready' then return null; end if;
 -- One immutable payload for each step. No replacement salt after a timeout or restart.
 insert into public.trade_queue_submissions(queue_id,step,order_id,ciphertext,signer) values(q.id,q.cursor,p_order_id,p_ciphertext,p_signer);
 next_steps=jsonb_set(q.steps,array[q.cursor::text],(q.steps->q.cursor)||jsonb_build_object('status','Submitting','attempt',gen_random_uuid(),'claimedAt',now(),'orderId',p_order_id,'signer',p_signer));
 return public.update_trade_queue(q.id,q.revision,q.status,q.cursor,next_steps);
end $$;
create function public.mark_background_post(p_id uuid,p_worker uuid,p_step integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare q public.trade_queues;
begin
 perform 1 from public.trade_queue_workers where queue_id=p_id and lease_owner=p_worker and lease_until>now() for update;
 if not found then return false; end if;
 select * into q from public.trade_queues where id=p_id for update;
 if q.execution<>'server' or q.status<>'Running' or q.cursor<>p_step or q.steps->q.cursor->>'status'<>'Submitting' then return false; end if;
 if not exists(select 1 from public.wallets w where w.workspace_id=q.workspace_id and w.id=q.steps->q.cursor->>'walletId' and w.enabled and w.archived_at is null and lower(w.address)=lower(q.steps->q.cursor->>'address') and lower(w.signer_address)=lower(q.steps->q.cursor->>'owner')) then return false; end if;
 update public.trade_queue_submissions set post_attempts=post_attempts+1,last_posted_at=now()
 where queue_id=q.id and step=q.cursor and post_attempts<3 and (last_posted_at is null or last_posted_at<now()-interval '30 seconds');
 return found;
end $$;
create function public.update_background_queue(p_id uuid,p_worker uuid,p_revision bigint,p_status text,p_cursor integer,p_steps jsonb,p_order jsonb default null)
returns public.trade_queues language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.trade_queue_workers where queue_id=p_id and lease_owner=p_worker and lease_until>now() for update;
 if not found then return null; end if;
 return public.update_trade_queue(p_id,p_revision,p_status,p_cursor,p_steps,p_order);
end $$;
revoke all on function public.lease_background_queue(uuid,uuid),public.release_background_queue(uuid,uuid,integer,text),public.prepare_background_submission(uuid,uuid,bigint,text,text,text),public.mark_background_post(uuid,uuid,integer),public.update_background_queue(uuid,uuid,bigint,text,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.lease_background_queue(uuid,uuid),public.release_background_queue(uuid,uuid,integer,text),public.prepare_background_submission(uuid,uuid,bigint,text,text,text),public.mark_background_post(uuid,uuid,integer),public.update_background_queue(uuid,uuid,bigint,text,integer,jsonb,jsonb) to service_role;

-- Scheduler is database-owned and continues while every browser is closed.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create table public.trade_queue_service (
 id boolean primary key default true check(id),
 endpoint text not null check(endpoint='https://polydesk-ten.vercel.app/api/trade-queues/worker'),
 enabled boolean not null default false,
 last_seen_at timestamptz
);
alter table public.trade_queue_service enable row level security;
revoke all on public.trade_queue_service from public,anon,authenticated;
grant all on public.trade_queue_service to service_role;
insert into public.trade_queue_service(id,endpoint) values(true,'https://polydesk-ten.vercel.app/api/trade-queues/worker');
create function public.wake_trade_queue_worker() returns bigint language plpgsql security definer set search_path='' as $$
declare target text; token text; request_id bigint;
begin
 select endpoint into target from public.trade_queue_service where id and enabled;
 if target is null then return null; end if;
 if not exists(select 1 from public.trade_queues q left join public.trade_queue_workers w on w.queue_id=q.id where q.execution='server' and q.status not in ('Stopped','Completed') and (q.status in ('Running','Stopping') or q.steps->q.cursor->>'status' in ('Submitting','Uncertain','Open','Partial','Settling')) and (w.queue_id is null or (w.lease_until<now() and w.next_run_at<=now()))) then return null; end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='polydesk_queue_worker_secret';
 if token is null then return null; end if;
 select net.http_post(url:=target,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),body:='{}'::jsonb,timeout_milliseconds:=50000) into request_id;
 return request_id;
end $$;
revoke all on function public.wake_trade_queue_worker() from public,anon,authenticated;
select cron.schedule('polydesk-background-limit-queues','10 seconds','select public.wake_trade_queue_worker()');
