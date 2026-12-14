-- STEP 2: run AFTER the new site is live. Closes public access.
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('visits', 'outreach')
             and policyname not like 'admin\_%'
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
revoke all on public.visits, public.outreach from anon;

-- OPTIONAL, permanent: erase IP addresses already stored.
-- Remove the leading "--" to run it.
-- update public.visits set location_isp = null,
--   events = (select coalesce(jsonb_agg(e - 'ip' - 'isp'), '[]'::jsonb)
--             from jsonb_array_elements(events::jsonb) e)
-- where events is not null;
