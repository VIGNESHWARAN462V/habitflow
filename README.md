# 🌱 HabitFlow

**Build better habits. One day at a time.**

HabitFlow is a mobile-first habit tracker web app that anyone can open on an
iOS or Android browser, install to their home screen (PWA), create their own
account, and track habits with smart reminders, streaks, a calendar history,
analytics and achievements. Each user's data is private to their account.

Built with **Vite + React + TypeScript** and plain CSS. Deployed for free on
**GitHub Pages**, and wrapped with **Capacitor** as native Android/iOS apps
with true lock-screen alarm notifications (see
[docs/NATIVE.md](docs/NATIVE.md)). Real multi-device accounts use **Supabase** (Auth +
Postgres with Row Level Security); without Supabase configured, the app runs
in a clearly-labelled local **demo mode**.

## Features

- **Accounts & authorisation** — email/password sign-up with **email
  confirmation** (check-your-email screen + resend), sign-in and sign-out.
  Passwords must be 8+ characters with a letter and a number.
  Unauthenticated visitors only see the auth screen. With Supabase,
  authorisation is enforced server-side by Row Level Security: users can
  only read/write their own habits, logs and settings. See
  [docs/SECURITY.md](docs/SECURITY.md).
- **App lock** — optional PIN lock (Settings → Security) that asks for a
  4–6 digit PIN on app start and after 1 minute in the background; native
  apps can unlock with Face ID / fingerprint. PIN is stored only on the
  device as a salted PBKDF2 hash.
- **Dashboard** — time-aware greeting, today's progress ring,
  total / completed / remaining counts, and today's habit cards.
- **Create / edit / delete habits** — title, description, emoji icon picker,
  colour, category, frequency (daily / weekdays / custom days), start date,
  reminder time with enable toggle and a **Repeat reminder** interval
  (Don't repeat / every 30 minutes / **every 1 hour** / every 2 hours /
  **Custom…** — any value from 5 to 720 minutes, e.g. 45 or 90).
- **Push notification reminders** — set a reminder time manually on each
  habit; with push enabled in Settings, a real Web Push notification
  arrives at that time **even when the app is closed** (sent by a
  Supabase Edge Function on a per-minute cron, in each user's timezone).
  They **keep repeating at the chosen interval — every
  30 minutes, 1 hour (default), 2 hours, or a custom interval you set
  (5–720 minutes) — until the habit is marked done** (max 48 repeats a
  day, stopping at midnight), or not at all if set to "Don't repeat".
- **In-app alarm (both notification + alarm)** — when HabitFlow is
  **open** at a habit's reminder time, a full-screen alarm rings with a
  looping WebAudio tone and vibration until you tap **Mark done**,
  **Snooze 5 min** or **Dismiss**; it re-rings at each repeat-interval
  slot while the habit is incomplete. When the app is **closed**, the
  push notification above arrives instead. Enable/test the sound once in
  **Settings → Alarm sound (in-app)** (browsers require a tap before
  audio can play); the on/off choice is stored per device in
  localStorage, no database column needed.
- **Streaks** — current and longest streak per habit, counting only
  scheduled days.
- **Calendar** — monthly history (all done / some done / missed) with
  backfilling: tap a past day to mark habits done or undone.
- **Analytics** — weekly and 30-day completion, best habit, 7-day bar
  chart, per-habit meters and simple insights.
- **Achievements** — 3 / 7 / 30-day streak badges, completion milestones,
  points (+10 per completion) and levels.
- **Settings** — display name, notification toggle + push enable/disable,
  in-app alarm sound enable/test, theme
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
3. In **Authentication → Providers → Email**, keep Email enabled and
   **"Confirm email" ON** (full-security setup): new users must click the
   confirmation link in their inbox before signing in — the app shows a
   check-your-email screen with a resend button. Set the minimum password
   length to 8, and set **Site URL** + **Redirect URLs**
   (Authentication → URL Configuration) to your deployed app URL. Full
   checklist in [docs/SECURITY.md](docs/SECURITY.md).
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

## Enable real push notifications (reminders when the app is closed)

Push needs Supabase (above) plus a VAPID key pair and a small scheduled
sender. One-time setup:

1. **Generate VAPID keys** (once, keep the private key secret):
   `npx web-push generate-vapid-keys`
2. **Add the public key to the app**: GitHub repo **Settings → Secrets and
   variables → Actions → Variables** → create `VITE_VAPID_PUBLIC_KEY` with
   the public key, then re-run the deploy workflow. (For local dev, put it
   in `.env.local` instead.)
3. **Deploy the Edge Function** `supabase/functions/send-reminders`:
   - Dashboard: **Edge Functions → Deploy a new function**, name it
     `send-reminders`, paste `supabase/functions/send-reminders/index.ts`.
   - Or CLI: `supabase functions deploy send-reminders`
4. **Set the function's secrets** (Edge Functions → send-reminders →
   Secrets, or `supabase secrets set ...`):
   - `VAPID_PUBLIC_KEY` — same public key as step 2
   - `VAPID_PRIVATE_KEY` — the private key from step 1 (never commit it)
   - `VAPID_SUBJECT` — `mailto:you@example.com`
   - `CRON_SECRET` — a long random string you invent
   (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided
   automatically.)
5. **Run the database + schedule setup**: open **SQL Editor**, paste
   [`supabase/push-setup.sql`](supabase/push-setup.sql), replace
   `<PROJECT_REF>`, `<ANON_KEY>` and `<CRON_SECRET>` (same value as
   step 4), and run it. This creates the `push_subscriptions` and
   `reminder_sends` tables, adds `user_settings.timezone`, and schedules
   a `pg_cron` job that calls the function every minute. On an existing
   project, also run [`supabase/repeat-interval.sql`](supabase/repeat-interval.sql)
   once to add the `habits.repeat_interval_minutes` column, then
   [`supabase/custom-interval.sql`](supabase/custom-interval.sql) once to
   allow custom repeat values (5–720 minutes) instead of presets only
   (new projects get both from `schema.sql`).

**For users:** open HabitFlow → **Settings → Push notifications → Enable
push notifications** and allow notifications. On **iPhone/iPad** (iOS
16.4+), push only works from the installed app: tap **Share → Add to Home
Screen**, open HabitFlow from the Home Screen, then enable push in
Settings. On Android Chrome it works from the browser or installed app.
Each device must enable push separately; disabling in Settings removes
that device's subscription.

## Project structure

```
src/
  App.tsx                 App shell: auth gate, tabs
  components/
    AuthScreen.tsx        Sign in / create account
    Dashboard.tsx         Greeting, progress ring, today's habits, starters
    HabitForm.tsx         Create/edit habit modal
    CalendarView.tsx      Monthly history + backfill
    Analytics.tsx         Weekly/monthly stats, chart, insights
    Awards.tsx            Badges, points, levels, streaks
    Settings.tsx          Profile, notifications + alarm, theme, sign out
    AlarmOverlay.tsx      Full-screen ringing alarm (done/snooze/dismiss)
  lib/
    auth.ts               Supabase Auth + local demo accounts
    store.ts              Data layer (Supabase or localStorage per user)
    supabase.ts           Client + config detection
    push.ts               Web Push subscribe/unsubscribe + state
    alarm.ts              In-app alarm tone/vibration engine (WebAudio)
    dates.ts              Scheduling, streaks, completion rates
    types.ts              Types, categories, icons, starter ideas
supabase/schema.sql       Tables + Row Level Security policies
supabase/push-setup.sql   Push tables + per-minute cron (existing projects)
supabase/repeat-interval.sql  Repeat-interval column (existing projects)
supabase/custom-interval.sql  Custom repeat values 5-720 min (existing projects)
supabase/functions/send-reminders/  Edge Function that sends push reminders
.github/workflows/deploy.yml  GitHub Pages deployment
.github/workflows/android-apk.yml  Android APK/AAB build + android-latest release
.github/workflows/ios-build.yml  iOS unsigned build verification
scripts/prepare-native.mjs  Generates+customises android/ ios/ in CI (not committed)
capacitor.config.ts       Native app config (com.vigneshwaran.habitflow)
docs/NATIVE.md            APK install, Play Store + App Store publishing steps
docs/SECURITY.md          Security model + Supabase dashboard checklist
resources/                App icon.png + alarm.wav (only native source assets)
public/                   PWA manifest, service worker, icons
```

## Native apps: Android APK now, Play Store + App Store later

- **Android (available now):** download `HabitFlow.apk` from the
  [android-latest release](https://github.com/VIGNESHWARAN462V/habitflow/releases/tag/android-latest)
  and install it directly — no Play Store needed. Alarms ring on the lock
  screen with sound + vibration while the app is closed/sleeping, repeating
  at your custom interval until the habit is marked done. Same account and
  habits as the web app. CI (`.github/workflows/android-apk.yml`) rebuilds
  and republishes the APK (plus the Play-ready `HabitFlow.aab`) on every
  push to `main`.
- **Google Play (later):** signed AAB build is ready; add the upload-keystore
  secrets, then follow the Play steps (developer account, privacy policy,
  data safety, exact-alarm/full-screen-intent declarations) in
  [docs/NATIVE.md](docs/NATIVE.md).
- **Apple App Store (later):** CI generates the iOS project and verifies it
  compiles (`.github/workflows/ios-build.yml`, unsigned IPA artifact).
  Native `android/`/`ios/` projects are generated in CI by
  `scripts/prepare-native.mjs`, not committed.
  Publishing needs an Apple Developer account ($99/year) for signing +
  TestFlight/App Store Connect — steps in [docs/NATIVE.md](docs/NATIVE.md).

## Limitations

- **Push needs the one-time setup above** (VAPID keys, Edge Function,
  cron). Without it — or in demo mode — no closed-app reminders are
  sent; the in-app alarm still rings while HabitFlow is open. On iOS,
  push requires
  iOS 16.4+ and the app installed to the Home Screen; each device must
  enable push separately in Settings.
- **Notification + alarm, with iOS limits.** You get both: a real
  ringing alarm (sound + vibration, full-screen) while HabitFlow is
  open, and a push notification when it is closed. Push notifications
  use a strong vibration pattern, stay on screen until opened
  (`requireInteraction`), and are sent with high urgency. Android
  honours the vibration pattern; iOS ignores it and uses the phone's
  notification sound/vibration settings — iPhone web apps cannot ring a
  true alarm or play a custom alarm sound while closed, nor override
  silent/Focus modes. For a wake-up alarm with the app closed on
  iPhone, pair HabitFlow with the phone's Clock alarm.
- **Demo mode is not secure storage.** Salted SHA-256 in localStorage is
  fine for a demo, but anyone with the device/browser profile can read the
  data. Use Supabase for real users.
- Password reset emails and social login are available through Supabase
  Auth settings but are not wired into the UI yet. Email confirmation is
  wired in and required (see docs/SECURITY.md).
