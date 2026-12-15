-- Run AFTER the sync-2fans-revenue function is deployed and its secrets are set.
-- In the SQL Editor, replace PUT-CRON-SECRET-HERE with the same value you saved
-- as CRON_SECRET. Do not save the real value in this file.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- The dashboard's server-side writer
grant select, insert, update on public.daily_stats to service_role;

-- Every hour. Running this file again replaces the same job.
select cron.schedule('sync-2fans-revenue', '5 * * * *', $$
  select net.http_post(
    url := 'https://wmiydawnybullqwnuqvq.supabase.co/functions/v1/sync-2fans-revenue',
    headers := jsonb_build_object('x-cron-secret', 'PUT-CRON-SECRET-HERE')
  );
$$);
