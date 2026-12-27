# HabitFlow security

How HabitFlow protects accounts and habit data, and the dashboard
settings that must stay enabled. The user chose **full security**:
email confirmation + app lock.

## What's protected, and how

### Accounts (Supabase Auth)
- Real accounts use Supabase Auth (email + password). Passwords are
  hashed and stored by Supabase — never by HabitFlow code.
- **Email confirmation is required**: after sign-up the app shows a
  "Check your email" screen with a resend button, and sign-in is blocked
  until the confirmation link is tapped. This stops fake/spam accounts
  and proves the user owns the email address.
- **Password policy** (enforced in the app at sign-up, mirrored in the
  dashboard): at least 8 characters with a letter and a number.
- Session tokens are stored by supabase-js in localStorage, refreshed
  automatically, and never logged. Auth callback tokens are stripped
  from the URL hash after use.
- The Supabase **anon key in the client is public by design** — it only
  identifies the project. The **service-role key must never** be put in
  client code, `VITE_*` env vars, or the repo; it lives only in the
  Edge Function's server-side environment.

### Data isolation (Row Level Security)
- Every table (`habits`, `habit_logs`, `user_settings`,
  `push_subscriptions`, `reminder_sends`) has RLS enabled
  (`supabase/schema.sql`).
- Policies allow each authenticated user to select/insert/update/delete
  **only rows where `user_id = auth.uid()`**. `reminder_sends` has no
  user policies at all — only the service-role Edge Function writes it.
- Unauthenticated visitors see only the auth screen; the client never
  queries another user's rows, and RLS would refuse if it tried.

### App lock (per device)
- Optional PIN lock in **Settings → Security**: 4–6 digit PIN, stretched
  with PBKDF2-SHA-256 (150,000 iterations, random salt); only the salt +
  hash are stored on the device. The PIN never leaves the device.
- Native apps can also unlock with **Face ID / fingerprint**
  (`@capgo/capacitor-native-biometric`); the PIN always remains as
  fallback.
- Locks on app start/sign-in and after **1 minute in the background**.
- Change/disable requires the current PIN. **Forgot PIN → sign out**
  clears the device lock; the account password is the root credential,
  so nobody can brick themselves out of their data.
- Scope: this stops someone who picks up an unlocked phone from reading
  habits. It is not a substitute for account security or device
  encryption, and a rooted/jailbroken device can bypass any client-side
  lock.

### Web/PWA hardening
- **Content-Security-Policy** meta injected into production builds
  (`vite.config.ts`): scripts only from self, connections only to
  `*.supabase.co` (HTTPS + WSS), no objects, `base-uri`/`form-action`
  locked to self. React inline styles require
  `style-src 'unsafe-inline'`; scripts do not get that exception.
- `Referrer-Policy: strict-origin-when-cross-origin` meta, so auth
  callback URLs aren't leaked to other sites.
- GitHub Pages cannot set response headers, so `X-Content-Type-Options`,
  `frame-ancestors`/clickjacking protection, and HSTS are **not**
  available on the current host. Moving to a host with header control
  (or a custom domain behind Cloudflare) would close that gap.

### Native app hardening (`scripts/prepare-native.mjs`)
- Android: `allowBackup="false"` (no cloud/device backup of session
  tokens or the PIN hash), `usesCleartextTraffic="false"`, and a network
  security config forbidding cleartext HTTP app-wide. Mixed content is
  blocked in the WebView (`capacitor.config.ts`).
- iOS: App Transport Security at its secure default — no exceptions,
  HTTPS only (the prepare script fails CI if an ATS exception appears).
- Release signing: set the `ANDROID_KEYSTORE_*` GitHub secrets before
  sharing the APK widely / publishing to Play (see `docs/NATIVE.md`).
  Until then the APK is debug-signed — installable, but switching signer
  later forces users to uninstall/reinstall. Keep the keystore and its
  passwords out of the repo; losing the Play upload key is recoverable
  via Play support, losing a direct-APK signing key is not.

### Demo mode
Without Supabase configured, accounts live in localStorage with salted
SHA-256 hashes. That is for trying the app only — it is not real
security, and the UI labels it as demo mode.

## Supabase dashboard checklist (project owner)

Authentication settings for the `habitflow` project — verify after any
dashboard change:

- [ ] **Confirm email: ON** (Authentication → Providers → Email).
      The app already handles the confirmation flow and resend.
- [ ] **Minimum password length: 8** (same screen). If a password
      character-requirement option is offered, require letters + digits
      to match the app policy.
- [ ] **Leaked password protection: ON** if available on the plan
      (Authentication → Providers → Email / Password security; checks
      HaveIBeenPwned). Requires a paid plan on some projects — enable
      when available.
- [ ] **Site URL** = `https://vigneshwaran462v.github.io/habitflow/`
      and the same URL in **Redirect URLs** (Authentication → URL
      Configuration). Confirmation links land here; the app strips the
      tokens from the URL after use.
- [ ] **Rate limits** reviewed (Authentication → Rate Limits): keep the
      defaults or stricter for sign-up / email sending, so the resend
      button can't be abused to spam inboxes.
- [ ] **Anonymous sign-ins: OFF** (not used by HabitFlow).
- [ ] Email templates keep the default confirmation link
      (`{{ .ConfirmationURL }}`); no custom redirect domains.

## Privacy notes

- Habit data is stored in the user's own Supabase project (Mumbai
  region) and is visible only to that user (RLS) and the project owner
  via the dashboard.
- Push subscriptions store the browser push endpoint + timezone so
  reminders fire at the right local time; disabling push deletes the
  subscription row.
- No analytics, ads, or third-party trackers are included.
- For Play Store / App Store listings: declare account creation, email
  collection, and habit data in the Data Safety / App Privacy forms;
  a privacy policy URL will be required (see `docs/NATIVE.md`).
