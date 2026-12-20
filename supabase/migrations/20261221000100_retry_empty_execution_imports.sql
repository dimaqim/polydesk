-- Retry checkpoints incorrectly completed by the initial SDK pagination call.
-- Previously archived executions and checkpoints with real data are retained.
delete from public.venue_history_progress checkpoint
where checkpoint.state = 'complete'
  and not exists (
    select 1 from public.venue_executions execution
    where execution.workspace_id = checkpoint.workspace_id
      and execution.wallet_id = checkpoint.wallet_id
  );
