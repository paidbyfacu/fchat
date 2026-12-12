-- "Prioritize post" in the queue panel stamps the runs that were waiting for that post when
-- the owner clicked. Among runs that are due, the latest stamp goes out first. New comments
-- never get a stamp, so the priority only covers the people who were in the queue at the click.
alter table flow_runs add column if not exists priority_at timestamptz;
