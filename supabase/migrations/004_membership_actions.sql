-- =====================================================================
-- Step 6: renew, freeze/unfreeze and change plan.
-- Run in Supabase SQL Editor after 001-003.
--
-- Each action runs in one transaction with the caller's permissions
-- (RLS applies), so admins and receptionists can both use them.
-- Plain payments are inserted directly into public.payments by the app.
-- =====================================================================

-- Shared checks for the money part of renew / change plan.
create or replace function public._check_money(p_total numeric, p_discount numeric, p_paid numeric, p_method text)
returns void language plpgsql immutable as $$
begin
  if p_discount < 0 or p_total < 0 then
    raise exception 'INVALID_DISCOUNT: discount cannot be more than the price';
  end if;
  if p_paid < 0 or p_paid > p_total then
    raise exception 'INVALID_AMOUNT: amount paid must be between 0 and the total';
  end if;
  if p_paid > 0 and (p_method is null or p_method not in ('cash', 'esewa', 'khalti', 'bank_transfer', 'card')) then
    raise exception 'INVALID_METHOD: choose a payment method';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Renew: new period starts the day after the latest end date if the
-- member is still active, otherwise today. No admission fee.
-- ---------------------------------------------------------------------
create or replace function public.renew_membership(
  p_member_id uuid, p_plan_id uuid, p_discount numeric, p_paid numeric, p_method text, p_note text default null
)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  g     uuid := public.current_gym_id();
  t     date := public.np_today();
  mem   public.members;
  pl    public.plans;
  last_end date;
  s     date;
  total numeric;
  ms    public.memberships;
  pay   public.payments;
begin
  select * into mem from public.members where id = p_member_id and gym_id = g;
  if not found then raise exception 'MEMBER_NOT_FOUND: member not found'; end if;
  select * into pl from public.plans where id = p_plan_id and gym_id = g and is_active;
  if not found then raise exception 'PLAN_NOT_FOUND: choose an active plan'; end if;

  select max(end_date) into last_end from public.memberships
   where member_id = p_member_id and status in ('active', 'frozen');
  s := case when last_end is not null and last_end >= t then last_end + 1 else t end;

  p_discount := coalesce(p_discount, 0);
  p_paid := coalesce(p_paid, 0);
  total := pl.price - p_discount;
  perform public._check_money(total, p_discount, p_paid, p_method);

  insert into public.memberships (gym_id, member_id, plan_id, plan_name, kind, start_date, end_date,
      plan_price, admission_fee, discount, total_amount, note)
  values (g, mem.id, pl.id, pl.name, 'renewal', s, public.compute_end_date(s, pl.duration_value, pl.duration_unit),
      pl.price, 0, p_discount, total, nullif(btrim(p_note), ''))
  returning * into ms;

  if p_paid > 0 then
    insert into public.payments (gym_id, member_id, membership_id, amount, method, note)
    values (g, mem.id, ms.id, p_paid, p_method, coalesce(nullif(btrim(p_note), ''), 'Renewal - ' || pl.name))
    returning * into pay;
  end if;

  return jsonb_build_object('member', to_jsonb(mem), 'membership', to_jsonb(ms),
    'payment', case when pay.id is null then null else to_jsonb(pay) end, 'balance_due', total - p_paid);
end $$;

-- ---------------------------------------------------------------------
-- Freeze the membership running today for p_days, starting today.
-- The end date (and any renewal queued after it) moves out by p_days.
-- ---------------------------------------------------------------------
create or replace function public.freeze_membership(p_member_id uuid, p_days int, p_reason text default null)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  g  uuid := public.current_gym_id();
  t  date := public.np_today();
  ms public.memberships;
begin
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'INVALID_DAYS: freeze for 1 to 365 days';
  end if;
  if exists (select 1 from public.memberships where member_id = p_member_id and gym_id = g
              and status = 'frozen' and freeze_until > t) then
    raise exception 'ALREADY_FROZEN: this membership is already frozen';
  end if;

  select * into ms from public.memberships
   where member_id = p_member_id and gym_id = g
     and status in ('active', 'frozen') and start_date <= t and end_date >= t
   order by end_date limit 1
   for update;
  if not found then
    raise exception 'NOT_ACTIVE: only a running membership can be frozen';
  end if;

  -- push queued renewals first (they start after the current end date)
  update public.memberships
     set start_date = start_date + p_days, end_date = end_date + p_days
   where member_id = p_member_id and id <> ms.id
     and status in ('active', 'frozen') and start_date > ms.end_date;

  update public.memberships
     set status = 'frozen', freeze_start = t, freeze_until = t + p_days,
         frozen_days = frozen_days + p_days, end_date = end_date + p_days
   where id = ms.id
  returning * into ms;

  insert into public.membership_freezes (gym_id, membership_id, member_id, start_date, days, reason)
  values (g, ms.id, p_member_id, t, p_days, nullif(btrim(p_reason), ''));

  return jsonb_build_object('freeze_until', ms.freeze_until, 'end_date', ms.end_date);
end $$;

-- ---------------------------------------------------------------------
-- Unfreeze early: give back the unused frozen days.
-- ---------------------------------------------------------------------
create or replace function public.unfreeze_membership(p_member_id uuid)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  g      uuid := public.current_gym_id();
  t      date := public.np_today();
  ms     public.memberships;
  unused int;
begin
  select * into ms from public.memberships
   where member_id = p_member_id and gym_id = g and status = 'frozen' and freeze_until > t
   order by end_date limit 1
   for update;
  if not found then
    raise exception 'NOT_FROZEN: this membership is not frozen';
  end if;

  unused := ms.freeze_until - t;

  update public.memberships
     set start_date = start_date - unused, end_date = end_date - unused
   where member_id = p_member_id and id <> ms.id
     and status in ('active', 'frozen') and start_date > ms.end_date;

  update public.memberships
     set status = 'active', freeze_until = t,
         end_date = end_date - unused, frozen_days = greatest(frozen_days - unused, 0)
   where id = ms.id
  returning * into ms;

  update public.membership_freezes set ended_on = t
   where id = (select id from public.membership_freezes
                where membership_id = ms.id and ended_on is null order by start_date desc limit 1);

  return jsonb_build_object('end_date', ms.end_date, 'days_returned', unused);
end $$;

-- Value of the unused days (today included) of a membership, excluding admission.
-- The app shows the same number before you confirm.
create or replace function public.plan_change_credit(p_total numeric, p_admission numeric, p_start date, p_end date, p_today date)
returns numeric language sql immutable as $$
  select case
    when p_end < p_today then 0
    else round(greatest(p_total - p_admission, 0)
               * (p_end - greatest(p_start, p_today) + 1)::numeric
               / (p_end - p_start + 1))
  end
$$;

-- ---------------------------------------------------------------------
-- Change / upgrade plan: the running membership ends yesterday and a new
-- one starts today. Unused days of the old plan become a credit.
-- ---------------------------------------------------------------------
create or replace function public.change_plan(
  p_member_id uuid, p_plan_id uuid, p_discount numeric, p_paid numeric, p_method text, p_note text default null
)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  g        uuid := public.current_gym_id();
  t        date := public.np_today();
  mem      public.members;
  pl       public.plans;
  old      public.memberships;
  credit   numeric;
  applied  numeric;
  total    numeric;
  ms       public.memberships;
  pay      public.payments;
begin
  select * into mem from public.members where id = p_member_id and gym_id = g;
  if not found then raise exception 'MEMBER_NOT_FOUND: member not found'; end if;
  select * into pl from public.plans where id = p_plan_id and gym_id = g and is_active;
  if not found then raise exception 'PLAN_NOT_FOUND: choose an active plan'; end if;

  select * into old from public.memberships
   where member_id = p_member_id and gym_id = g and start_date <= t and end_date >= t
     and (status = 'active' or (status = 'frozen' and freeze_until <= t))
   order by end_date limit 1
   for update;
  if not found then
    raise exception 'NOT_ACTIVE: no running membership to change (unfreeze it, or use Renew if it has expired)';
  end if;
  if old.plan_id = pl.id then
    raise exception 'SAME_PLAN: the member is already on this plan';
  end if;
  if exists (select 1 from public.memberships where member_id = p_member_id
              and status in ('active', 'frozen') and start_date > old.end_date) then
    raise exception 'HAS_UPCOMING: this member already has a renewal queued after the current plan';
  end if;

  credit := public.plan_change_credit(old.total_amount, old.admission_fee, old.start_date, old.end_date, t);
  p_discount := coalesce(p_discount, 0);
  p_paid := coalesce(p_paid, 0);
  applied := least(credit, greatest(pl.price - p_discount, 0));
  total := pl.price - p_discount - applied;
  perform public._check_money(total, p_discount, p_paid, p_method);

  update public.memberships set status = 'replaced', end_date = greatest(start_date, t - 1)
   where id = old.id;

  insert into public.memberships (gym_id, member_id, plan_id, plan_name, kind, start_date, end_date,
      plan_price, admission_fee, discount, total_amount, note)
  values (g, mem.id, pl.id, pl.name, 'upgrade', t, public.compute_end_date(t, pl.duration_value, pl.duration_unit),
      pl.price, 0, p_discount + applied, total,
      concat_ws('. ', case when applied > 0 then format('Credit Rs. %s from %s', applied, old.plan_name) end, nullif(btrim(p_note), '')))
  returning * into ms;

  if p_paid > 0 then
    insert into public.payments (gym_id, member_id, membership_id, amount, method, note)
    values (g, mem.id, ms.id, p_paid, p_method, coalesce(nullif(btrim(p_note), ''), 'Plan change to ' || pl.name))
    returning * into pay;
  end if;

  return jsonb_build_object('member', to_jsonb(mem), 'membership', to_jsonb(ms),
    'payment', case when pay.id is null then null else to_jsonb(pay) end,
    'balance_due', total - p_paid, 'credit', applied);
end $$;

revoke all on function public._check_money(numeric, numeric, numeric, text) from public, anon;
revoke all on function public.renew_membership(uuid, uuid, numeric, numeric, text, text) from public, anon;
revoke all on function public.freeze_membership(uuid, int, text) from public, anon;
revoke all on function public.unfreeze_membership(uuid) from public, anon;
revoke all on function public.change_plan(uuid, uuid, numeric, numeric, text, text) from public, anon;
grant execute on function public._check_money(numeric, numeric, numeric, text) to authenticated;
grant execute on function public.renew_membership(uuid, uuid, numeric, numeric, text, text) to authenticated;
grant execute on function public.freeze_membership(uuid, int, text) to authenticated;
grant execute on function public.unfreeze_membership(uuid) to authenticated;
grant execute on function public.change_plan(uuid, uuid, numeric, numeric, text, text) to authenticated;
