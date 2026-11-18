-- ALL-IN-ONE setup: migrations 001-006 combined. Paste this whole file into Supabase SQL Editor and click Run, ONCE, on a new project.
-- (Generated from supabase/migrations/. If you already ran some of those files, run only the missing ones instead.)

-- ====================== migrations/001_schema.sql ======================
-- =====================================================================
-- Gym Membership Management App - core schema
-- Run this whole file once in Supabase Dashboard -> SQL Editor.
--
-- Conventions
--  * Every business table has gym_id; Row Level Security limits each
--    staff user to rows of their own gym.
--  * Dates are calendar dates in Nepal time (Asia/Kathmandu).
--  * memberships.end_date is the LAST valid day (inclusive).
--      Monthly starting 2026-11-17 -> ends 2026-12-16.
--  * Member status is never stored; it is calculated from dates:
--      active   : more than 7 days left
--      expiring : 0-7 days left
--      expired  : end date has passed
--      frozen   : paused (status = 'frozen' and freeze not yet over)
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Date helpers
-- ---------------------------------------------------------------------
create or replace function public.np_today()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Kathmandu')::date
$$;

-- End date (inclusive) for a plan duration.
create or replace function public.compute_end_date(p_start date, p_value int, p_unit text)
returns date language sql immutable as $$
  select case
    when p_unit = 'months' then (p_start + make_interval(months => p_value))::date - 1
    else p_start + p_value - 1
  end
$$;

create or replace function public.membership_display_status(p_status text, p_end date, p_freeze_until date)
returns text language sql stable as $$
  select case
    when p_end is null then 'none'
    when p_status = 'frozen' and (p_freeze_until is null or p_freeze_until > public.np_today()) then 'frozen'
    when p_end < public.np_today() then 'expired'
    when p_end - public.np_today() <= 7 then 'expiring'
    else 'active'
  end
$$;

-- ---------------------------------------------------------------------
-- gyms
-- ---------------------------------------------------------------------
create table public.gyms (
  id              uuid primary key default gen_random_uuid(),
  name            text not null default 'My Gym',
  logo_url        text,
  address         text,
  phone           text,
  email           text,
  pan_vat         text,
  -- [{ "name": "Morning", "start": "05:00", "end": "10:00" }, ...]
  shifts          jsonb not null default
    '[{"name":"Morning","start":"05:00","end":"10:00"},{"name":"Evening","start":"16:00","end":"21:00"}]'::jsonb,
  closed_days     text[] not null default '{}',           -- e.g. {'Saturday'}
  member_prefix   text not null default 'GYM',
  member_seq      integer not null default 0,
  receipt_seq     integer not null default 0,
  -- free-form app settings: date_display ('ad' | 'both'), block_expired_checkin, reminder_template ...
  settings        jsonb not null default '{"date_display":"ad","block_expired_checkin":false}'::jsonb,
  setup_completed boolean not null default false,
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- profiles  (= "users" / staff; one row per Supabase auth user)
-- ---------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  full_name  text not null default '',
  email      text not null,
  phone      text,
  role       text not null check (role in ('admin', 'receptionist')),
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.profiles (gym_id);

-- Staff the admin has added. When someone signs up with this email
-- they are attached to the gym with this role.
create table public.staff_invites (
  id         uuid primary key default gen_random_uuid(),
  gym_id     uuid not null references public.gyms(id) on delete cascade,
  email      text not null,
  full_name  text,
  phone      text,
  role       text not null default 'receptionist' check (role in ('admin', 'receptionist')),
  created_by uuid references auth.users(id) on delete set null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create unique index staff_invites_email_open on public.staff_invites (lower(email)) where used_at is null;

-- ---------------------------------------------------------------------
-- Auth helpers used by RLS (security definer so they can read profiles)
-- ---------------------------------------------------------------------
create or replace function public.current_gym_id()
returns uuid language sql stable security definer set search_path = public as $$
  select gym_id from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.app_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid() and is_active), false)
$$;

-- New auth user -> profile.
--  * invited email          -> joins that gym with the invited role
--  * very first user        -> creates the gym and becomes admin
--  * anyone else            -> rejected (sign-ups closed)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  inv public.staff_invites;
  new_gym uuid;
begin
  perform pg_advisory_xact_lock(727274);  -- serialise first-admin creation

  select * into inv from public.staff_invites
   where lower(email) = lower(new.email) and used_at is null
   order by created_at desc limit 1;

  if found then
    insert into public.profiles (id, gym_id, full_name, email, phone, role)
    values (new.id, inv.gym_id,
            coalesce(nullif(inv.full_name, ''), new.raw_user_meta_data->>'full_name', ''),
            new.email, inv.phone, inv.role);
    update public.staff_invites set used_at = now() where id = inv.id;
  elsif not exists (select 1 from public.gyms) then
    insert into public.gyms (name)
    values (coalesce(nullif(new.raw_user_meta_data->>'gym_name', ''), 'My Gym'))
    returning id into new_gym;
    insert into public.profiles (id, gym_id, full_name, email, role)
    values (new.id, new_gym, coalesce(new.raw_user_meta_data->>'full_name', ''), new.email, 'admin');
  else
    raise exception 'SIGNUPS_CLOSED: ask your gym admin to add you as staff';
  end if;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- trainers
-- ---------------------------------------------------------------------
create table public.trainers (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  full_name      text not null,
  phone          text,
  specialization text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);
create index on public.trainers (gym_id);

-- ---------------------------------------------------------------------
-- plans
-- ---------------------------------------------------------------------
create table public.plans (
  id             uuid primary key default gen_random_uuid(),
  gym_id         uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  name           text not null,
  duration_value integer not null check (duration_value > 0),
  duration_unit  text not null default 'months' check (duration_unit in ('days', 'months')),
  price          numeric(10,2) not null check (price >= 0),
  admission_fee  numeric(10,2) not null default 0 check (admission_fee >= 0),
  description    text,
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now()
);
create index on public.plans (gym_id);

-- ---------------------------------------------------------------------
-- members
-- ---------------------------------------------------------------------
create table public.members (
  id                 uuid primary key default gen_random_uuid(),
  gym_id             uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  member_code        text not null,               -- GYM-0001 (auto)
  full_name          text not null,
  photo_url          text,                        -- storage path in member-photos bucket
  gender             text check (gender in ('male', 'female', 'other')),
  date_of_birth      date,
  phone              text not null,
  email              text,
  address            text,
  emergency_name     text,
  emergency_relation text,
  emergency_phone    text,
  height_cm          numeric(5,1),
  weight_kg          numeric(5,1),
  fitness_goal       text check (fitness_goal in ('weight_loss', 'muscle_gain', 'general_fitness')),
  medical_notes      text,
  trainer_id         uuid references public.trainers(id) on delete set null,
  shift              text,
  joined_on          date not null default public.np_today(),
  created_by         uuid default auth.uid() references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (gym_id, member_code),
  unique (gym_id, phone)
);
create index on public.members (gym_id, full_name);

-- Normalise phone (digits only, drop +977) and assign member_code.
create or replace function public.members_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  g public.gyms;
begin
  new.phone := regexp_replace(coalesce(new.phone, ''), '[^0-9]', '', 'g');
  if length(new.phone) > 10 and new.phone like '977%' then
    new.phone := substr(new.phone, 4);
  end if;
  if length(new.phone) < 7 then
    raise exception 'INVALID_PHONE: phone number is too short';
  end if;
  if new.emergency_phone is not null then
    new.emergency_phone := nullif(regexp_replace(new.emergency_phone, '[^0-9]', '', 'g'), '');
  end if;

  if tg_op = 'INSERT' then
    if new.member_code is null or new.member_code = '' then
      update public.gyms set member_seq = member_seq + 1
       where id = new.gym_id returning * into g;
      new.member_code := g.member_prefix || '-' || lpad(g.member_seq::text, 4, '0');
    end if;
  else
    new.member_code := old.member_code;   -- never changes
    new.updated_at := now();
  end if;
  return new;
end $$;

create trigger members_before_write
  before insert or update on public.members
  for each row execute function public.members_before_write();

-- ---------------------------------------------------------------------
-- memberships  (one row per purchased period: join, renewal, upgrade)
-- ---------------------------------------------------------------------
create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  member_id     uuid not null references public.members(id) on delete cascade,
  plan_id       uuid references public.plans(id) on delete set null,
  plan_name     text not null,                    -- snapshot at purchase time
  kind          text not null default 'new' check (kind in ('new', 'renewal', 'upgrade')),
  start_date    date not null,
  end_date      date not null,
  -- lifecycle: active | frozen | replaced (by an upgrade) | cancelled
  status        text not null default 'active' check (status in ('active', 'frozen', 'replaced', 'cancelled')),
  frozen_days   integer not null default 0 check (frozen_days >= 0),
  freeze_start  date,
  freeze_until  date,                             -- membership resumes on this date
  plan_price    numeric(10,2) not null default 0,
  admission_fee numeric(10,2) not null default 0,
  discount      numeric(10,2) not null default 0,
  total_amount  numeric(10,2) not null default 0, -- plan_price + admission_fee - discount
  note          text,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  check (end_date >= start_date),
  check (discount >= 0 and total_amount >= 0)
);
create index on public.memberships (member_id, end_date desc);
create index on public.memberships (gym_id, end_date);

-- History of freezes
create table public.membership_freezes (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  membership_id uuid not null references public.memberships(id) on delete cascade,
  member_id     uuid not null references public.members(id) on delete cascade,
  start_date    date not null,
  days          integer not null check (days > 0),
  ended_on      date,                             -- set when unfrozen early
  reason        text,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index on public.membership_freezes (membership_id);

-- ---------------------------------------------------------------------
-- payments
-- ---------------------------------------------------------------------
create table public.payments (
  id            uuid primary key default gen_random_uuid(),
  gym_id        uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  member_id     uuid not null references public.members(id) on delete cascade,
  membership_id uuid references public.memberships(id) on delete set null,
  receipt_no    text,
  amount        numeric(10,2) not null check (amount > 0),
  method        text not null check (method in ('cash', 'esewa', 'khalti', 'bank_transfer', 'card')),
  paid_on       date not null default public.np_today(),
  note          text,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (gym_id, receipt_no)
);
create index on public.payments (member_id);
create index on public.payments (gym_id, paid_on);

create or replace function public.payments_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  g public.gyms;
begin
  if new.receipt_no is null or new.receipt_no = '' then
    update public.gyms set receipt_seq = receipt_seq + 1
     where id = new.gym_id returning * into g;
    new.receipt_no := 'RC-' || lpad(g.receipt_seq::text, 5, '0');
  end if;
  return new;
end $$;

create trigger payments_before_insert
  before insert on public.payments
  for each row execute function public.payments_before_insert();

-- ---------------------------------------------------------------------
-- attendance
-- ---------------------------------------------------------------------
create table public.attendance (
  id               uuid primary key default gen_random_uuid(),
  gym_id           uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  member_id        uuid not null references public.members(id) on delete cascade,
  check_in_time    timestamptz not null default now(),
  check_in_date    date not null default public.np_today(),
  status_at_checkin text,                         -- member status when they checked in
  checked_in_by    uuid default auth.uid() references auth.users(id) on delete set null
);
create index on public.attendance (gym_id, check_in_date);
create index on public.attendance (member_id, check_in_time desc);

-- ---------------------------------------------------------------------
-- member_overview: one row per member with current membership,
-- calculated status, days left and balance due.
-- ---------------------------------------------------------------------
create or replace view public.member_overview with (security_invoker = true) as
select
  m.*,
  t.full_name                                     as trainer_name,
  cm.id                                           as membership_id,
  cm.plan_id,
  cm.plan_name,
  cm.start_date,
  cm.end_date,
  cm.status                                       as membership_status,
  cm.freeze_until,
  public.membership_display_status(cm.status, cm.end_date, cm.freeze_until) as status,
  cm.end_date - public.np_today()                 as days_left,
  case when cm.id is null then null else cm.end_date - cm.start_date + 1 end as total_days,
  coalesce(b.billed, 0)                           as total_billed,
  coalesce(p.paid, 0)                             as total_paid,
  greatest(coalesce(b.billed, 0) - coalesce(p.paid, 0), 0) as balance_due,
  la.last_check_in
from public.members m
left join public.trainers t on t.id = m.trainer_id
left join lateral (
  select ms.* from public.memberships ms
   where ms.member_id = m.id and ms.status in ('active', 'frozen')
   order by ms.end_date desc, ms.created_at desc
   limit 1
) cm on true
left join lateral (
  select sum(total_amount) as billed from public.memberships
   where member_id = m.id and status <> 'cancelled'
) b on true
left join lateral (
  select sum(amount) as paid from public.payments where member_id = m.id
) p on true
left join lateral (
  select max(check_in_time) as last_check_in from public.attendance where member_id = m.id
) la on true;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.gyms               enable row level security;
alter table public.profiles           enable row level security;
alter table public.staff_invites      enable row level security;
alter table public.trainers           enable row level security;
alter table public.plans              enable row level security;
alter table public.members            enable row level security;
alter table public.memberships        enable row level security;
alter table public.membership_freezes enable row level security;
alter table public.payments           enable row level security;
alter table public.attendance         enable row level security;

-- gyms: staff read their gym, admin edits it
create policy gyms_select on public.gyms for select to authenticated using (id = public.current_gym_id());
create policy gyms_update on public.gyms for update to authenticated
  using (id = public.current_gym_id() and public.is_admin())
  with check (id = public.current_gym_id() and public.is_admin());

-- profiles: staff see colleagues; only admin edits (role, active flag ...)
create policy profiles_select on public.profiles for select to authenticated using (gym_id = public.current_gym_id() or id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin())
  with check (gym_id = public.current_gym_id() and public.is_admin());

-- staff_invites: admin only
create policy invites_admin on public.staff_invites for all to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin())
  with check (gym_id = public.current_gym_id() and public.is_admin());

-- trainers + plans: staff read, admin writes
create policy trainers_select on public.trainers for select to authenticated using (gym_id = public.current_gym_id());
create policy trainers_admin  on public.trainers for all to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin())
  with check (gym_id = public.current_gym_id() and public.is_admin());

create policy plans_select on public.plans for select to authenticated using (gym_id = public.current_gym_id());
create policy plans_admin  on public.plans for all to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin())
  with check (gym_id = public.current_gym_id() and public.is_admin());

-- members / memberships / freezes / attendance: staff read+insert+update, admin deletes
do $$
declare t text;
begin
  foreach t in array array['members', 'memberships', 'membership_freezes', 'attendance'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (gym_id = public.current_gym_id())', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (gym_id = public.current_gym_id())', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (gym_id = public.current_gym_id()) with check (gym_id = public.current_gym_id())', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (gym_id = public.current_gym_id() and public.is_admin())', t);
  end loop;
end $$;

-- payments: staff read+record, only admin edits or deletes
create policy payments_select on public.payments for select to authenticated using (gym_id = public.current_gym_id());
create policy payments_insert on public.payments for insert to authenticated with check (gym_id = public.current_gym_id());
create policy payments_update on public.payments for update to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin())
  with check (gym_id = public.current_gym_id() and public.is_admin());
create policy payments_delete on public.payments for delete to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin());

grant select on public.member_overview to authenticated;

-- ---------------------------------------------------------------------
-- Storage: member photos (private) and gym logo (public)
-- Files are stored under "<gym_id>/..." so policies can check the folder.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('member-photos', 'member-photos', false)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('gym-assets', 'gym-assets', true)
  on conflict (id) do nothing;

create policy "staff read member photos" on storage.objects for select to authenticated
  using (bucket_id = 'member-photos' and (storage.foldername(name))[1] = public.current_gym_id()::text);
create policy "staff upload member photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'member-photos' and (storage.foldername(name))[1] = public.current_gym_id()::text);
create policy "staff update member photos" on storage.objects for update to authenticated
  using (bucket_id = 'member-photos' and (storage.foldername(name))[1] = public.current_gym_id()::text);
create policy "admin delete member photos" on storage.objects for delete to authenticated
  using (bucket_id = 'member-photos' and (storage.foldername(name))[1] = public.current_gym_id()::text and public.is_admin());

create policy "admin manage gym assets" on storage.objects for all to authenticated
  using (bucket_id = 'gym-assets' and (storage.foldername(name))[1] = public.current_gym_id()::text and public.is_admin())
  with check (bucket_id = 'gym-assets' and (storage.foldername(name))[1] = public.current_gym_id()::text and public.is_admin());

-- ====================== migrations/002_sample_data.sql ======================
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

-- ====================== migrations/003_register_member.sql ======================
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

-- ====================== migrations/004_membership_actions.sql ======================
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

-- ====================== migrations/005_dashboard.sql ======================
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

-- ====================== migrations/006_reminders.sql ======================
-- =====================================================================
-- Step 9: reminder history, so staff can see who was already contacted.
-- Run in Supabase SQL Editor after 001-005.
-- =====================================================================

create table public.reminder_log (
  id        uuid primary key default gen_random_uuid(),
  gym_id    uuid not null default public.current_gym_id() references public.gyms(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  kind      text not null check (kind in ('expiring', 'expired', 'due', 'birthday')),
  channel   text not null default 'whatsapp' check (channel in ('whatsapp', 'sms', 'call', 'other')),
  sent_at   timestamptz not null default now(),
  sent_by   uuid default auth.uid() references auth.users(id) on delete set null
);
create index on public.reminder_log (gym_id, sent_at desc);
create index on public.reminder_log (member_id, sent_at desc);

alter table public.reminder_log enable row level security;

create policy reminder_log_select on public.reminder_log for select to authenticated
  using (gym_id = public.current_gym_id());
create policy reminder_log_insert on public.reminder_log for insert to authenticated
  with check (gym_id = public.current_gym_id() and sent_by = auth.uid());
create policy reminder_log_delete on public.reminder_log for delete to authenticated
  using (gym_id = public.current_gym_id() and public.is_admin());
