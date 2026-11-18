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
