# Total Gym Manager

React + Tailwind frontend, Supabase (Postgres + Auth) backend. Built for gyms in Nepal: NPR currency, Nepal time zone, eSewa/Khalti payment methods.

## Setup (about 10 minutes)

1. **Create a Supabase project** at https://supabase.com (free tier is fine). Pick the Mumbai/Singapore region for the lowest latency from Nepal.
2. **Create the database.** Open **SQL Editor → New query**, paste the whole of `supabase/migrations/001_schema.sql` and click **Run**. Then do the same, in order, for every other file in `supabase/migrations/` (`002_…`, `003_…`, …). When a new build step adds a file, run just that new file.
3. **Auth settings.** In **Authentication → Sign In / Providers → Email**, you can turn off **Confirm email** so new staff can log in immediately. If you leave it on, each new user must click the link in their email before signing in.
4. **Connect the app.** Copy `.env.example` to `.env.local` and fill in your **Project URL** and **anon public key** from **Project Settings → API**.
5. **Run it:**
   ```bash
   npm install
   npm run dev
   ```
   Open http://localhost:5173.
6. **Create the admin.** On the login screen choose **First-time setup**, enter your name, gym name, email and password. The first account becomes the gym **admin**. After that, public sign-up is closed: only staff the admin adds can join.
7. **Sample data (optional).** On the dashboard click **Load sample data** to get 14 sample members across every status (active, expiring, expired, frozen, with dues).

## Roles

| | Admin | Receptionist |
|---|---|---|
| Add/edit members, record payments, check-in | ✅ | ✅ |
| Delete records, edit payments | ✅ | ❌ |
| Plans, trainers, staff, gym settings | ✅ | read only |
| Reports | ✅ | ❌ |

These rules are enforced in the database with Row Level Security, not just hidden in the UI.

## Database

| Table | Purpose |
|---|---|
| `gyms` | Gym details, shifts, Member ID / receipt counters, settings |
| `profiles` | Staff accounts (the "users" table), role `admin` / `receptionist` |
| `staff_invites` | Staff added by the admin; attached to the gym on first sign-up |
| `plans` | Membership plans (duration in days or months, price, admission fee) |
| `trainers` | Trainers that can be assigned to members |
| `members` | Member details; `member_code` (GYM-0001) is generated automatically |
| `memberships` | Each purchased period (new / renewal / upgrade), freeze info, amount billed |
| `membership_freezes` | Freeze history |
| `payments` | Payments (receipt no. RC-00001 generated automatically) |
| `attendance` | Check-ins |
| `member_overview` (view) | One row per member: current plan, calculated status, days left, balance due |

**Status rules** (calculated, never stored): `end_date` is the last valid day.
Active = more than 7 days left · Expiring soon = 0–7 days left · Expired = end date passed · Frozen = paused.

## Putting it online (Vercel)

1. Sign in at https://vercel.com with GitHub and **Add New → Project → Import** this repository.
2. Under **Environment Variables** add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (same values as `.env.local`), then **Deploy**.
3. In Supabase → **Authentication → URL Configuration**, set **Site URL** to your Vercel address (e.g. `https://total-gym-manager.vercel.app`) and add it under **Redirect URLs**.

Every `git push` to `main` redeploys automatically. `vercel.json` makes page links (e.g. `/members/…`) work on refresh.

## SMS reminders (optional, later)

WhatsApp reminders work out of the box. Automatic SMS needs a Nepali SMS gateway account
(e.g. Sparrow SMS or Aakash SMS). A server-side template is in `supabase/functions/send-sms/`;
the API token is stored as a Supabase secret (`supabase secrets set SMS_TOKEN=...`), never in the app.
Check the request format in that file against your provider's current documentation before using it.

## Build progress

- [x] 1. Auth + database schema
- [x] 2. Gym setup wizard (+ Settings: gym details, timings, staff & trainers, preferences incl. BS dates)
- [x] 3. Plans management
- [x] 4. Member registration + receipt (photo upload/webcam, PDF + print)
- [x] 5. Member list, profile and status logic
- [x] 6. Renew / freeze / change plan / payments (+ Payments page with dues)
- [x] 7. Dashboard
- [x] 8. Attendance + QR (camera scan, ID cards, daily log)
- [x] 9. Reminders (WhatsApp templates, reminder history, SMS placeholder)
- [x] 10. Reports + export (revenue, joins/renewals/expired, dues; CSV + PDF)
