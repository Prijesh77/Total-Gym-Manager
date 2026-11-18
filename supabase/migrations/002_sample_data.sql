-- =====================================================================
-- Sample data loader.
-- After you sign up as admin, run in the SQL editor:   (or use the
-- "Load sample data" button in the app)
--     select public.seed_sample_data();
-- It only works for an admin and only when the gym has no members yet.
-- Dates are relative to today, so statuses always look realistic.
-- =====================================================================

-- Picks the gym's plan for a sample name: same name, else same length
-- (Monthly = 1 month ...), else the cheapest active plan.
create or replace function public.sample_pick_plan(p_gym uuid, p_name text)
returns public.plans language sql stable as $$
  select * from public.plans
   where gym_id = p_gym and is_active
   order by (name = p_name) desc,
            (duration_unit = 'months' and duration_value = case p_name
               when 'Monthly' then 1 when 'Quarterly' then 3 when 'Half-yearly' then 6 else 12 end) desc,
            price
   limit 1
$$;

create or replace function public.seed_sample_data(p_gym_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  g        uuid := coalesce(public.current_gym_id(), p_gym_id);
  t        date := public.np_today();
  tr       uuid[];
  r        record;
  p        public.plans;
  pp       public.plans;
  mem_id   uuid;
  ms_id    uuid;
  s        date;
  e        date;
  total    numeric;
  n_members int := 0;
begin
  if g is null then
    raise exception 'No gym found for current user';
  end if;
  -- inside the app: must be admin. From SQL editor (no auth.uid()) a gym id must be passed.
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only an admin can load sample data';
  end if;
  if exists (select 1 from public.members where gym_id = g) then
    raise exception 'SAMPLE_EXISTS: this gym already has members';
  end if;

  -- Plans (only if none yet)
  if not exists (select 1 from public.plans where gym_id = g) then
    insert into public.plans (gym_id, name, duration_value, duration_unit, price, admission_fee, description, sort_order) values
      (g, 'Monthly',     1, 'months',  2500, 1000, 'Full gym access for 1 month', 1),
      (g, 'Quarterly',   3, 'months',  6500, 1000, 'Full gym access for 3 months', 2),
      (g, 'Half-yearly', 6, 'months', 12000,  500, 'Full gym access for 6 months', 3),
      (g, 'Yearly',     12, 'months', 22000,    0, 'Full gym access for 12 months, admission free', 4);
  end if;

  -- Trainers
  with ins as (
    insert into public.trainers (gym_id, full_name, phone, specialization) values
      (g, 'Bikash Thapa',  '9841234567', 'Strength & Bodybuilding'),
      (g, 'Sunita Rai',    '9851098765', 'Cardio & Yoga'),
      (g, 'Rajan Gurung',  '9803456789', 'CrossFit & Functional')
    returning id, full_name
  ) select array_agg(id order by full_name) into tr from ins;
  -- tr[1] Bikash, tr[2] Rajan, tr[3] Sunita

  for r in
    select * from (values
      -- name, gender, dob, phone, email, address, goal, trainer#, shift, plan, start offset (days ago), paid share, method, discount, prev plan, prev start offset, freeze days ago, freeze length, notes
      ('Aarav Shrestha',  'male',   date '1996-03-12', '9841000001', 'aarav.shrestha@gmail.com', 'Baneshwor, Kathmandu',     'muscle_gain',     1, 'Evening', 'Monthly',     10,  1.0, 'esewa',         0, 'Monthly',     40, null::int, null::int, null),
      ('Sita Sharma',     'female', date '1999-07-22', '9851000002', 'sita.sharma@gmail.com',    'Lazimpat, Kathmandu',      'weight_loss',     3, 'Morning', 'Quarterly',   87,  1.0, 'khalti',      500, null,          null, null, null, null),
      ('Ramesh Adhikari', 'male',   date '1988-11-05', '9803000003', null,                       'Kalanki, Kathmandu',       'general_fitness', null, 'Morning', 'Monthly',  36,  1.0, 'cash',          0, null,          null, null, null, 'Knee pain - avoid heavy squats'),
      ('Anjali Karki',    'female', date '1994-01-30', '9841000004', 'anjali.karki@yahoo.com',   'Jawalakhel, Lalitpur',     'general_fitness', 3, 'Morning', 'Yearly',     120,  1.0, 'bank_transfer', 0, null,          null, null, null, null),
      ('Bishal Tamang',   'male',   date '2000-09-14', '9860000005', null,                       'Boudha, Kathmandu',        'muscle_gain',     1, 'Evening', 'Half-yearly', 178,  1.0, 'cash',          0, null,          null, null, null, null),
      ('Pooja Gurung',    'female', date '2001-05-02', '9846000006', 'pooja.gurung@gmail.com',   'Lakeside, Pokhara',        'weight_loss',     3, 'Evening', 'Monthly',     26,  0.6, 'esewa',         0, null,          null, null, null, null),
      ('Suman Maharjan',  'male',   date '1992-12-19', '9841000007', 'suman.mhj@gmail.com',      'Patan Dhoka, Lalitpur',    'muscle_gain',     2, 'Morning', 'Quarterly',   40,  1.0, 'card',          0, null,          null, null, null, null),
      ('Nisha Rai',       'female', date '1997-04-08', '9818000008', null,                       'Chabahil, Kathmandu',      'weight_loss',     null, 'Morning', 'Monthly',  62,  1.0, 'cash',          0, null,          null, null, null, null),
      ('Kiran Poudel',    'male',   date '1990-08-25', '9849000009', 'kiran.poudel@gmail.com',   'Bhaktapur Durbar Square',  'general_fitness', 2, 'Evening', 'Half-yearly',  30,  1.0, 'bank_transfer', 1000, null,       null, 5, 15, 'Travelling to Pokhara - freeze'),
      ('Sabina Magar',    'female', date '2003-02-17', '9862000010', null,                       'Kirtipur, Kathmandu',      'general_fitness', null, 'Morning', 'Monthly',   2,  0.5, 'khalti',        0, null,          null, null, null, null),
      ('Dipesh Bhandari', 'male',   date '1985-06-11', '9851000011', 'dipesh.b@hotmail.com',     'Maharajgunj, Kathmandu',   'muscle_gain',     1, 'Evening', 'Yearly',     300,  1.0, 'bank_transfer', 2000, null,       null, null, null, 'Mild asthma - keep inhaler nearby'),
      ('Manisha Thapa',   'female', date '1998-10-03', '9841000012', 'manisha.thapa@gmail.com',  'Thamel, Kathmandu',        'weight_loss',     3, 'Morning', 'Monthly',     27,  1.0, 'esewa',         0, 'Monthly',     60, null, null, null),
      ('Prakash Khadka',  'male',   date '1993-03-28', '9808000013', null,                       'Gongabu, Kathmandu',       'general_fitness', 2, 'Evening', 'Quarterly',  100,  0.8, 'cash',          0, null,          null, null, null, null),
      ('Srijana Basnet',  'female', (t - interval '27 years')::date, '9845000014', 'srijana.basnet@gmail.com', 'Dharan, Sunsari', 'general_fitness', 3, 'Morning', 'Monthly', 5, 1.0, 'esewa', 0, null, null, null, null, null)
    ) as v(full_name, gender, dob, phone, email, address, goal, trainer_no, shift, plan_name, start_ago,
           paid_share, method, discount, prev_plan, prev_start_ago, freeze_ago, freeze_days, medical)
  loop
    p := public.sample_pick_plan(g, r.plan_name);

    insert into public.members (gym_id, full_name, gender, date_of_birth, phone, email, address,
        emergency_name, emergency_relation, emergency_phone, height_cm, weight_kg, fitness_goal,
        medical_notes, trainer_id, shift, joined_on)
    values (g, r.full_name, r.gender, r.dob, r.phone, r.email, r.address,
        'Family contact', case when r.gender = 'female' then 'Mother' else 'Father' end,
        '98' || lpad((abs(hashtext(r.full_name)) % 100000000)::text, 8, '0'),
        case when r.gender = 'female' then 155 + (length(r.full_name) % 10) else 165 + (length(r.full_name) % 12) end,
        case when r.gender = 'female' then 52 + (length(r.full_name) % 15) else 64 + (length(r.full_name) % 20) end,
        r.goal, r.medical, case when r.trainer_no is null then null else tr[r.trainer_no] end,
        r.shift, t - coalesce(r.prev_start_ago, r.start_ago))
    returning id into mem_id;
    n_members := n_members + 1;

    -- previous (older) membership -> current one is a renewal
    if r.prev_plan is not null then
      pp := public.sample_pick_plan(g, r.prev_plan);
      s := t - r.prev_start_ago;
      e := public.compute_end_date(s, pp.duration_value, pp.duration_unit);
      total := pp.price + pp.admission_fee;
      insert into public.memberships (gym_id, member_id, plan_id, plan_name, kind, start_date, end_date,
          plan_price, admission_fee, discount, total_amount)
      values (g, mem_id, pp.id, pp.name, 'new', s, e, pp.price, pp.admission_fee, 0, total)
      returning id into ms_id;
      insert into public.payments (gym_id, member_id, membership_id, amount, method, paid_on, note)
      values (g, mem_id, ms_id, total, r.method, s, 'Admission + ' || pp.name);
    end if;

    -- current membership
    s := t - r.start_ago;
    e := public.compute_end_date(s, p.duration_value, p.duration_unit);
    total := p.price + case when r.prev_plan is null then p.admission_fee else 0 end - r.discount;
    insert into public.memberships (gym_id, member_id, plan_id, plan_name, kind, start_date, end_date,
        plan_price, admission_fee, discount, total_amount)
    values (g, mem_id, p.id, p.name, case when r.prev_plan is null then 'new' else 'renewal' end, s, e,
        p.price, case when r.prev_plan is null then p.admission_fee else 0 end, r.discount, total)
    returning id into ms_id;

    insert into public.payments (gym_id, member_id, membership_id, amount, method, paid_on, note)
    values (g, mem_id, ms_id, round(total * r.paid_share, -2), r.method, s,
            case when r.paid_share < 1 then 'Partial payment' else null end);

    -- frozen membership
    if r.freeze_ago is not null then
      update public.memberships
         set status = 'frozen', frozen_days = r.freeze_days,
             freeze_start = t - r.freeze_ago, freeze_until = t - r.freeze_ago + r.freeze_days,
             end_date = end_date + r.freeze_days
       where id = ms_id;
      insert into public.membership_freezes (gym_id, membership_id, member_id, start_date, days, reason)
      values (g, ms_id, mem_id, t - r.freeze_ago, r.freeze_days, 'Out of town');
    end if;

    -- attendance: roughly 4 visits a week while the membership was usable (last 45 days)
    insert into public.attendance (gym_id, member_id, check_in_time, check_in_date, status_at_checkin)
    select g, mem_id,
           ((d + (case when r.shift = 'Morning' then time '06:00' else time '17:00' end)
               + make_interval(mins => (abs(hashtext(r.full_name || d::text)) % 90)))
             at time zone 'Asia/Kathmandu'),
           d, 'active'
      from generate_series(greatest(t - 45, t - coalesce(r.prev_start_ago, r.start_ago)), t - 1, interval '1 day') as gs(dd)
      cross join lateral (select gs.dd::date as d) x
     where abs(hashtext(r.full_name || d::text)) % 7 < 4
       and d <= e
       and (r.freeze_ago is null or d < t - r.freeze_ago);
  end loop;

  -- A few check-ins today
  insert into public.attendance (gym_id, member_id, check_in_time, check_in_date, status_at_checkin)
  select g, id, now() - make_interval(mins => (row_number() over (order by member_code))::int * 37), t, 'active'
    from public.members
   where gym_id = g and full_name in ('Aarav Shrestha', 'Anjali Karki', 'Suman Maharjan', 'Dipesh Bhandari', 'Sabina Magar');

  return jsonb_build_object(
    'members', n_members,
    'plans', (select count(*) from public.plans where gym_id = g),
    'trainers', (select count(*) from public.trainers where gym_id = g),
    'payments', (select count(*) from public.payments where gym_id = g),
    'attendance', (select count(*) from public.attendance where gym_id = g)
  );
end $$;

revoke all on function public.seed_sample_data(uuid) from public, anon;
revoke all on function public.sample_pick_plan(uuid, text) from public, anon;
grant execute on function public.seed_sample_data(uuid) to authenticated;
