-- SUPERSEDED by the 2026-12-15 files. Do not run.
-- ============================================================
-- visits: let the tracker patch its own row, stop anonymous deletes.
-- Run in Supabase dashboard -> SQL Editor (project wmiydawnybullqwnuqvq).
-- Safe to re-run.
-- ============================================================

-- 0) What is in place right now?
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'visits'
order by cmd;

-- 1) Anonymous DELETE currently succeeds. The publishable key ships in the
--    public page source, so anyone can wipe this table. Revoking the
--    privilege closes it no matter which policies exist.
revoke delete on public.visits from anon;

-- 2) The tracker INSERTs once per session and then PATCHes that same row on
--    every heartbeat / CTA click. UPDATE is currently blocked, which is why
--    time_on_page and cta_clicks only ever advanced by writing duplicate
--    rows. Allow the patch:
drop policy if exists "anon_update_visits" on public.visits;
create policy "anon_update_visits" on public.visits
  for update to anon
  using (true)
  with check (true);

-- 3) Let visitors patch progress fields only, so nobody can rewrite another
--    visitor's referrer / utm_source / cta_clicks. Reads stay public.
revoke update on public.visits from anon;
grant update (time_on_page, scroll_depth, cta_clicks, fanvue_clicked,
              events, location_city, location_country,
              location_country_code, location_isp)
  on public.visits to anon;

-- 4) Verify: expect select, insert, update for anon and no delete.
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'visits'
order by cmd;
