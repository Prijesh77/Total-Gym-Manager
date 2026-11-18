-- =====================================================================
-- Step 4: member registration in one transaction.
-- Run in Supabase SQL Editor after 001 and 002.
--
-- Creates the member, their first membership and the first payment
-- together, so a failure never leaves half a registration behind.
-- Runs with the caller's permissions (RLS applies), so admins and
-- receptionists can both use it.
-- =====================================================================

create or replace function public.register_member(
  p_member   jsonb,          -- member fields (see insert below)
  p_plan_id  uuid,
  p_start    date,
  p_discount numeric,        -- amount in Rs. (UI converts % to Rs.)
  p_paid     numeric,        -- amount received now (0 allowed)
  p_method   text,
  p_note     text default null
)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  g     uuid := public.current_gym_id();
  pl    public.plans;
  r     public.members;
  m     public.members;
  ms    public.memberships;
  pay   public.payments;
  total numeric;
begin
  if g is null then
    raise exception 'NOT_STAFF: your account is not linked to a gym';
  end if;

  select * into pl from public.plans where id = p_plan_id and gym_id = g and is_active;
  if not found then
    raise exception 'PLAN_NOT_FOUND: choose an active plan';
  end if;

  p_discount := coalesce(p_discount, 0);
  p_paid := coalesce(p_paid, 0);
  total := pl.price + pl.admission_fee - p_discount;
  if p_discount < 0 or total < 0 then
    raise exception 'INVALID_DISCOUNT: discount cannot be more than the total';
  end if;
  if p_paid < 0 or p_paid > total then
    raise exception 'INVALID_AMOUNT: amount paid must be between 0 and the total';
  end if;
  if p_start is null then
    p_start := public.np_today();
  end if;

  r := jsonb_populate_record(null::public.members, p_member);

  insert into public.members (gym_id, full_name, gender, date_of_birth, phone, email, address,
      emergency_name, emergency_relation, emergency_phone, height_cm, weight_kg, fitness_goal,
      medical_notes, trainer_id, shift, joined_on)
  values (g, btrim(r.full_name), r.gender, r.date_of_birth, r.phone, nullif(btrim(r.email), ''), nullif(btrim(r.address), ''),
      nullif(btrim(r.emergency_name), ''), nullif(btrim(r.emergency_relation), ''), r.emergency_phone,
      r.height_cm, r.weight_kg, r.fitness_goal, nullif(btrim(r.medical_notes), ''), r.trainer_id,
      nullif(r.shift, ''), p_start)
  returning * into m;

  insert into public.memberships (gym_id, member_id, plan_id, plan_name, kind, start_date, end_date,
      plan_price, admission_fee, discount, total_amount)
  values (g, m.id, pl.id, pl.name, 'new', p_start,
      public.compute_end_date(p_start, pl.duration_value, pl.duration_unit),
      pl.price, pl.admission_fee, p_discount, total)
  returning * into ms;

  if p_paid > 0 then
    if p_method is null or p_method not in ('cash', 'esewa', 'khalti', 'bank_transfer', 'card') then
      raise exception 'INVALID_METHOD: choose a payment method';
    end if;
    insert into public.payments (gym_id, member_id, membership_id, amount, method, paid_on, note)
    values (g, m.id, ms.id, p_paid, p_method, public.np_today(),
            coalesce(nullif(btrim(p_note), ''), 'Admission + ' || pl.name))
    returning * into pay;
  end if;

  return jsonb_build_object(
    'member', to_jsonb(m),
    'membership', to_jsonb(ms),
    'payment', case when pay.id is null then null else to_jsonb(pay) end,
    'balance_due', total - p_paid
  );
end $$;

revoke all on function public.register_member(jsonb, uuid, date, numeric, numeric, text, text) from public, anon;
grant execute on function public.register_member(jsonb, uuid, date, numeric, numeric, text, text) to authenticated;
