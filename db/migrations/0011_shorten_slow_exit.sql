-- The slow restart after an Instagram limit went from one hour to 35 minutes.
-- A slow restart already running when this version is deployed still had the
-- one-hour end time stored: bring it 25 minutes forward, like a new one.
-- If that end time is already past, the slow restart is simply over.
update app_settings
set value = to_char(
  (value::timestamptz - interval '25 minutes') at time zone 'UTC',
  'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
)
where key like 'ig_slow_until:%'
  and value::timestamptz > now();
