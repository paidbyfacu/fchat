-- One-time recovery, 11/12/2026: during the DUET reel Meta's rate limit made hundreds of
-- runs fail after their 6 retries. From now on the limit pauses sends instead of failing
-- them, so these runs go back to the queue, oldest first, and leave as Meta allows.
-- Only failures for the limit, within the 7 days of the private reply, and only if the
-- person did not start a newer run of the same automation. The engine checks the 7 days
-- and the 24 h window again before sending.
with requeue as (
  select r.id from flow_runs r
  where r.status = 'failed'
    and (r.error::text ilike '%rate limit%' or r.error::text ilike '%request limit%')
    and r.started_at > now() - interval '6 days 12 hours'
    and not exists (
      select 1 from flow_runs n
      where n.contact_id = r.contact_id and n.automation_id = r.automation_id and n.started_at > r.started_at
    )
), runs as (
  update flow_runs r
     set status = 'waiting', waiting_for = 'time', resume_at = r.started_at, attempts = 0,
         finished_at = null, error = '{"message":"requeued after the rate limit"}'
    from requeue q
   where r.id = q.id
  returning r.comment_event_id
)
update comment_events ce
   set status = 'matched', error = null
  from runs
 where ce.id = runs.comment_event_id and ce.status = 'failed';
