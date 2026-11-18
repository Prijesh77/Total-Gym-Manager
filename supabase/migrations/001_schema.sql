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
