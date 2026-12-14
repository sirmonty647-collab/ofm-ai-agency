-- STEP 1: run BEFORE publishing the new site. Only adds things; the current
-- site keeps working. Replace PUT-YOUR-EMAIL-HERE with your dashboard login.
-- First create that user: Supabase > Authentication > Users > Add user.

create or replace function public.track_visit(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r public.visits;
begin
  if pg_column_size(p) > 100000 then return; end if;
  r := jsonb_populate_record(null::public.visits, p);
  if r.session_id is null or r.session_id !~ '^sess_[0-9]+_[a-z0-9]+$' then return; end if;
  perform pg_advisory_xact_lock(hashtext(r.session_id));

  update public.visits v set
    scroll_depth   = greatest(v.scroll_depth, r.scroll_depth),
    time_on_page   = greatest(v.time_on_page, r.time_on_page),
    cta_clicks     = greatest(v.cta_clicks, r.cta_clicks),
    fanvue_clicked = coalesce(v.fanvue_clicked, false) or coalesce(r.fanvue_clicked, false),
    location_city  = coalesce(r.location_city, v.location_city),
    location_country = coalesce(r.location_country, v.location_country),
    location_country_code = coalesce(r.location_country_code, v.location_country_code),
    location_isp   = coalesce(r.location_isp, v.location_isp),
    events         = r.events
  where v.session_id = r.session_id;

  if not found then
    insert into public.visits (session_id, "timestamp", model, page_url, referrer,
      utm_source, device_type, screen_size, language, timezone, scroll_depth,
      time_on_page, cta_clicks, fanvue_clicked, location_city, location_country,
      location_country_code, location_isp, events)
    values (r.session_id, r."timestamp", r.model, r.page_url, r.referrer,
      r.utm_source, r.device_type, r.screen_size, r.language, r.timezone, r.scroll_depth,
      r.time_on_page, r.cta_clicks, r.fanvue_clicked, r.location_city, r.location_country,
      r.location_country_code, r.location_isp, r.events);
  end if;
end $$;
revoke all on function public.track_visit(jsonb) from public;
grant execute on function public.track_visit(jsonb) to anon, authenticated;

-- Who may read the dashboard
create table if not exists public.dashboard_admins (user_id uuid primary key);
alter table public.dashboard_admins enable row level security;
revoke all on public.dashboard_admins from anon, authenticated;

create or replace function public.is_dashboard_admin() returns boolean
language sql security definer set search_path = public stable as
$$ select exists (select 1 from public.dashboard_admins where user_id = auth.uid()) $$;

insert into public.dashboard_admins
  select id from auth.users where email = 'PUT-YOUR-EMAIL-HERE'
  on conflict do nothing;

alter table public.visits enable row level security;
alter table public.outreach enable row level security;
grant select on public.visits to authenticated;
grant select, insert on public.outreach to authenticated;

drop policy if exists admin_read_visits on public.visits;
create policy admin_read_visits on public.visits for select to authenticated
  using (public.is_dashboard_admin());
drop policy if exists admin_outreach on public.outreach;
create policy admin_outreach on public.outreach for all to authenticated
  using (public.is_dashboard_admin()) with check (public.is_dashboard_admin());

-- Daily figures you type in (signed-in dashboard only)
create table if not exists public.daily_stats (
  model text not null, date date not null,
  spend numeric, profile_views int, new_subs int, revenue numeric,
  primary key (model, date)
);
alter table public.daily_stats enable row level security;
revoke all on public.daily_stats from anon;
grant select, insert, update on public.daily_stats to authenticated;
drop policy if exists admin_daily on public.daily_stats;
create policy admin_daily on public.daily_stats for all to authenticated
  using (public.is_dashboard_admin()) with check (public.is_dashboard_admin());

-- Must say 1. If it says 0, the email above doesn't match your user.
select count(*) as admins from public.dashboard_admins;
