-- Own send cap, so FChat never reaches Meta's limit of private replies per hour.
-- Each private reply takes a slot here right before going to Meta; the engine counts
-- the slots of the last minute and of the last hour. Rows older than a day are deleted
-- by the cron, they are only needed for the count.
create table if not exists send_log (
  id bigserial primary key,
  ig_account_id uuid not null references ig_accounts(id) on delete cascade,
  kind text not null,
  at timestamptz not null default now()
);
create index if not exists send_log_window_idx on send_log (ig_account_id, kind, at);

-- Runs waiting for Meta, for the cap or for a retry: the wake-up chain looks for them.
create index if not exists flow_runs_held_idx on flow_runs (resume_at)
  where status = 'waiting' and waiting_for = 'time' and error is not null;
