-- =====================================================================
-- Step 7: dashboard numbers in one call.
-- Run in Supabase SQL Editor after 001-004.
--
-- Aggregates are computed in the database so they stay correct however
-- many payments/members there are. Revenue is returned only to admins
-- (receptionists don't see revenue figures).
-- =====================================================================

create or replace function public.dashboard_stats()
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  t      date := public.np_today();
  admin  boolean := public.is_admin();
  m0     date := date_trunc('month', t)::date;   -- first day of this month
  result jsonb;
begin
  with mo as (
    select id, status, balance_due from public.member_overview
  ),
  months as (
    select (m0 - make_interval(months => n))::date as m from generate_series(5, 0, -1) as n
  )
  select jsonb_build_object(
    'today',            t,
    'total',            (select count(*) from mo),
    'active',           (select count(*) from mo where status = 'active'),
    'expiring',         (select count(*) from mo where status = 'expiring'),
    'expired',          (select count(*) from mo where status = 'expired'),
    'frozen',           (select count(*) from mo where status = 'frozen'),
    'no_plan',          (select count(*) from mo where status = 'none'),
    'dues_total',       (select coalesce(sum(balance_due), 0) from mo),
    'dues_members',     (select count(*) from mo where balance_due > 0),
    'checkins_today',   (select count(*) from public.attendance where check_in_date = t),
    'revenue_month',    case when admin then (select coalesce(sum(amount), 0) from public.payments where paid_on >= m0 and paid_on <= t) end,
    'revenue_last_month', case when admin then (select coalesce(sum(amount), 0) from public.payments
                              where paid_on >= (m0 - interval '1 month')::date and paid_on < m0) end,
    'monthly', (
      select jsonb_agg(jsonb_build_object(
        'month', m,
        'revenue', case when admin then (select coalesce(sum(amount), 0) from public.payments
                    where paid_on >= m and paid_on < (m + interval '1 month')::date) end,
        'new_members', (select count(*) from public.members
                    where joined_on >= m and joined_on < (m + interval '1 month')::date),
        'renewals', (select count(*) from public.memberships
                    where kind in ('renewal', 'upgrade') and status <> 'cancelled'
                      and created_at >= (m::timestamp at time zone 'Asia/Kathmandu')
                      and created_at < ((m + interval '1 month')::timestamp at time zone 'Asia/Kathmandu'))
      ) order by m)
      from months
    ),
    'birthdays', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'full_name', b.full_name, 'member_code', b.member_code, 'phone', b.phone,
        'photo_url', b.photo_url, 'status', b.status,
        'age', extract(year from age(t, b.date_of_birth))::int
      ) order by b.full_name), '[]'::jsonb)
      from public.member_overview b
      where b.date_of_birth is not null
        and extract(month from b.date_of_birth) = extract(month from t)
        and (extract(day from b.date_of_birth) = extract(day from t)
             -- 29 Feb birthdays are celebrated on 28 Feb in non-leap years
             or (extract(month from t) = 2 and extract(day from t) = 28
                 and extract(day from b.date_of_birth) = 29
                 and extract(day from (date_trunc('year', t) + interval '1 month 28 days')) <> 29))
    )
  ) into result;
  return result;
end $$;

revoke all on function public.dashboard_stats() from public, anon;
grant execute on function public.dashboard_stats() to authenticated;
