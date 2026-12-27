# 🌱 HabitFlow

**Build better habits. One day at a time.**

HabitFlow is a mobile-first habit tracker web app that anyone can open on an
iOS or Android browser, install to their home screen (PWA), create their own
account, and track habits with smart reminders, streaks, a calendar history,
analytics and achievements. Each user's data is private to their account.

Built with **Vite + React + TypeScript** and plain CSS. Deployed for free on
**GitHub Pages**. Real multi-device accounts use **Supabase** (Auth +
Postgres with Row Level Security); without Supabase configured, the app runs
in a clearly-labelled local **demo mode**.

## Features

- **Accounts & authorisation** — email/password sign-up, sign-in and
  sign-out. Unauthenticated visitors only see the auth screen. With
  Supabase, authorisation is enforced server-side by Row Level Security:
  users can only read/write their own habits, logs and settings.
- **Dashboard** — time-aware greeting, today's progress ring,
  total / completed / remaining counts, and today's habit cards.
- **Create / edit / delete habits** — title, description, emoji icon picker,
  colour, category, frequency (daily / weekdays / custom days), start date,
  reminder time with enable toggle and repeat-if-missed.
- **Smart reminders** — when a habit's reminder time passes and it isn't
  done, an in-app banner appears with **Mark done** / **Remind later**
  (30-minute snooze). If the user grants permission, a browser notification
  fires too. (Reminders fire while the app is open; see Limitations.)
- **Streaks** — current and longest streak per habit, counting only
  scheduled days.
- **Calendar** — monthly history (all done / some done / missed) with
  backfilling: tap a past day to mark habits done or undone.
- **Analytics** — weekly and 30-day completion, best habit, 7-day bar
  chart, per-habit meters and simple insights.
- **Achievements** — 3 / 7 / 30-day streak badges, completion milestones,
  points (+10 per completion) and levels.
- **Settings** — display name, notification toggle + permission, theme
  (system / light / dark), sign out.
- **Starter ideas** — Morning Exercise, Drink Water, Read 10 Pages, Learn
  JavaScript, Wake Up Early and Sleep Early prefill the create form.
- **Installable PWA** — web manifest + service worker; "Add to Home Screen"
  on iOS/Android gives an app-like experience.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173/
```

Without any environment variables the app runs in **demo mode**: accounts
are stored in the browser's localStorage with salted SHA-256 password
hashes, and each account's data is isolated under its own key. Demo data
never leaves the device and does not sync — it is for trying the app out.

Production build:

```bash
npm run build      # type-checks, then builds into dist/
npm run preview    # preview the production build
```

## Deploy to GitHub Pages (free, public link for everyone)

1. Create a GitHub repository named **`habitflow`** (the Vite `base` is set
   to `/habitflow/` for a project site — if you rename the repo, update
   `base` in `vite.config.ts` or set the `VITE_BASE` env var in the
   workflow).
2. Push this code to the `main` branch.
3. In the repo: **Settings → Pages → Build and deployment → Source:
   GitHub Actions**.
4. The included workflow (`.github/workflows/deploy.yml`) builds with
   `npm ci` + `npm run build` and deploys `dist/` on every push to `main`.
5. Your app goes live at `https://<your-username>.github.io/habitflow/` —
   share that link; anyone can open it on iOS/Android and add it to their
   home screen.

## Connect Supabase for real accounts (sync across devices)

Demo mode keeps data on one device. For real accounts that work on any
phone:

1. Create a free project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard open **SQL Editor**, paste the contents of
   [`supabase/schema.sql`](supabase/schema.sql), and run it. This creates the
   `habits`, `habit_logs` and `user_settings` tables with Row Level
   Security policies so each user can only access their own rows.
3. In **Authentication → Providers**, keep Email enabled. Optionally turn
   off "Confirm email" (Authentication → Settings) so friends can sign up
   and start immediately; with confirmation on, they must click the link in
   their inbox before signing in.
4. Copy your project URL and anon (public) key from **Settings → API**.
5. Add them to GitHub: repo **Settings → Secrets and variables → Actions →
   Variables** → create `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
   The deploy workflow already reads these variables at build time.
6. Re-run the workflow (push a commit or use **Actions → Deploy HabitFlow →
   Run workflow**). The live app now uses Supabase Auth; every user gets
   their own private, synced data.

For local development against Supabase, copy `.env.example` to `.env.local`
and fill in the same two values.

> The anon key is safe to ship in a web app: it only identifies the
> project. Access control comes from the RLS policies in `schema.sql` —
> never disable RLS, and never put the `service_role` key in the app.

## Project structure

```
src/
  App.tsx                 App shell: auth gate, tabs, reminder engine
  components/
    AuthScreen.tsx        Sign in / create account
    Dashboard.tsx         Greeting, progress ring, today's habits, starters
    HabitForm.tsx         Create/edit habit modal
    ReminderBanner.tsx    Smart reminder (Mark done / Remind later)
    CalendarView.tsx      Monthly history + backfill
    Analytics.tsx         Weekly/monthly stats, chart, insights
    Awards.tsx            Badges, points, levels, streaks
    Settings.tsx          Profile, notifications, theme, sign out
  lib/
    auth.ts               Supabase Auth + local demo accounts
    store.ts              Data layer (Supabase or localStorage per user)
    supabase.ts           Client + config detection
    dates.ts              Scheduling, streaks, completion rates
    types.ts              Types, categories, icons, starter ideas
supabase/schema.sql       Tables + Row Level Security policies
.github/workflows/deploy.yml  GitHub Pages deployment
public/                   PWA manifest, service worker, icons
```

## Limitations

- **Reminders need the app open.** Browsers can't reliably wake a closed
  web app without a push server (Web Push + VAPID + a backend scheduler,
  e.g. Supabase Edge Functions + `pg_cron`). The in-app banner and browser
  notification cover the "app open / recently used" case. Adding true push
  is the natural next step.
- **Demo mode is not secure storage.** Salted SHA-256 in localStorage is
  fine for a demo, but anyone with the device/browser profile can read the
  data. Use Supabase for real users.
- Email confirmation, password reset emails and social login are available
  through Supabase Auth settings but are not wired into the UI beyond
  sign-up/sign-in.
