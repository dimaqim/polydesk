-- Extend the existing private journal. No signing/API secrets are persisted.
alter table public.bridge_transfers
 add column direction text not null default 'Deposit' check(direction in ('Deposit','Withdrawal')),
 add column recipient_address text check(recipient_address ~ '^0x[0-9a-fA-F]{40}$'),
 add column destination_chain_id integer not null default 137 check(destination_chain_id in (1,137,42161,8453)),
 add column destination_token_address text not null default '0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB',
 add column relayer_id text check(char_length(relayer_id) between 1 and 200);
update public.bridge_transfers set recipient_address=trading_address where recipient_address is null;
alter table public.bridge_transfers alter column recipient_address set not null;
alter table public.bridge_transfers drop constraint bridge_transfers_status_check;
alter table public.bridge_transfers add constraint bridge_transfers_status_check
 check(status in ('Prepared','Authorizing','Submitted','SourceConfirmed','BridgeCompleted','Completed','Failed'));
create unique index bridge_relayer_transaction on public.bridge_transfers(relayer_id) where relayer_id is not null;
