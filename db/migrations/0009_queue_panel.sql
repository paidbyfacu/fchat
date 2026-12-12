-- The queue panel refreshes every few seconds and reads the last messages FChat sent:
-- an index over sent bot messages keeps that read cheap as the inbox grows.
create index if not exists messages_bot_sent_idx on messages (created_at desc)
  where direction = 'out' and sent_by = 'bot' and error is null;
