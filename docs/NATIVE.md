# HabitFlow native apps (Android APK now, Play Store + App Store later)

HabitFlow is one codebase with three shells:

| Shell | How users get it | Lock-screen alarm while closed/sleeping |
| --- | --- | --- |
| Web / PWA (GitHub Pages) | https://vigneshwaran462v.github.io/habitflow/ | Push notification (iPhone web apps cannot ring a true alarm) |
| **Android app (APK)** | **Direct download from GitHub Releases — available now** | **Yes — sound + vibration, exact-time** |
| iOS app | App Store / TestFlight later (needs Apple Developer account) | Yes — local notification with alarm sound |

Native wrapping is [Capacitor](https://capacitorjs.com) (`capacitor.config.ts`,
app id `com.vigneshwaran.habitflow`). The generated `android/` and `ios/`
projects are **not committed to git** (100+ files, many binary) — CI
regenerates them on every build (`npx cap add …`) and
`scripts/prepare-native.mjs` applies all customisations (alarm
permissions, signing-from-env with debug fallback, launcher/App icons
generated from `resources/icon.png`, `alarm.wav` from `resources/`,
notification icon, iOS plist strings/background modes). The only native
source assets committed are `resources/icon.png` and `resources/alarm.wav`. Alarm scheduling lives in
`src/lib/nativeAlarm.ts`: on login, on every habit/completion change and on
app resume it (re)schedules the next 7 days of reminder slots (reminder time
+ repeat-interval repeats, max 12/day/habit, max 60 pending — iOS allows 64)
as local notifications with the bundled `alarm.wav` sound. Marking a habit
done cancels its remaining repeats that day. On the web this code is a no-op;
Web Push + the in-app alarm keep working there.

---

## Android: download and install the APK (now)

Every push to `main` runs `.github/workflows/android-apk.yml`, which builds
the release APK/AAB and publishes them to the rolling **`android-latest`**
GitHub Release:

**https://github.com/VIGNESHWARAN462V/habitflow/releases/tag/android-latest**

Install on an Android phone:

1. Open the release link on the phone and download **`HabitFlow.apk`**.
2. Tap the downloaded file. Android will ask to allow installs from that
   source (browser/file manager) — allow it once ("Install unknown apps").
3. Install, open HabitFlow, sign in with the same account as the web app.
4. Allow **notifications** when asked. On Android 14+, also allow
   **"Alarms & reminders"** (exact alarms) if the system asks — without it
   reminders can be delayed by battery optimisation.
5. Set a habit reminder a few minutes ahead, lock the phone, and confirm the
   alarm rings with sound + vibration. It repeats at your custom interval
   until you mark the habit done.

Updates: download the newer APK from the same release link and install over
the top — data and login are kept (same signing key + increasing version
code; CI sets `versionCode` from the workflow run number).

> Signing note: until the release-keystore secrets below are set, CI signs
> with the debug key. That APK installs fine directly, but if you later
> switch to the real upload key, Android treats it as a different signer and
> users must uninstall/reinstall once. **Set the keystore secrets before
> sharing the APK widely** so the signer never changes.

### Create the upload keystore and add CI secrets (one time)

```bash
keytool -genkeypair -v -keystore habitflow-upload.keystore \
  -alias habitflow -keyalg RSA -keysize 2048 -validity 10000
# Back this file + passwords up somewhere safe. Losing it = you can never
# update the Play Store listing under the same app identity again.
base64 -w0 habitflow-upload.keystore   # copy the output
```

GitHub repo → Settings → Secrets and variables → Actions → **Secrets**:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | base64 output above |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `habitflow` |
| `ANDROID_KEY_PASSWORD` | key password |

The workflow decodes the keystore and the generated `android/app/build.gradle`
(signing block injected by `scripts/prepare-native.mjs`) picks it up
from the environment; without the secrets it gracefully falls back to debug
signing. The same signed build produces `HabitFlow.aab` (Play bundle) as a
workflow artifact and release asset.

---

## Publish on Google Play later

1. **Developer account:** https://play.google.com/console — one-time **$25**
   registration fee, identity verification can take a few days.
2. Create the app (package `com.vigneshwaran.habitflow` — cannot change
   later), complete store listing (icon `resources/icon.png`, screenshots,
   descriptions), and enrol in **Play App Signing** (Google holds the final
   signing key; your keystore above becomes the *upload* key).
3. Upload the **AAB** (`HabitFlow.aab` from the release/artifact — must be
   signed with the upload keystore secrets, not the debug fallback) to a
   testing track first (internal testing → closed → production). Note: new
   personal developer accounts must run a closed test with 12+ testers for
   14 days before production access.
4. **Privacy policy URL** (required): a public page stating what data is
   collected (account email, habits/logs stored in Supabase), why, and how to
   delete it. Can be a simple page on GitHub Pages.
5. **Data safety form:** declare account email + user content (habits)
   collected, encrypted in transit, deletable on request; no ads, no data
   sold/shared.
6. **Permission declarations** (Play Console → App content):
   - `USE_EXACT_ALARM` / `SCHEDULE_EXACT_ALARM`: declare the core use case —
     user-set habit alarm reminders that must fire at the exact time. (Play
     restricts `USE_EXACT_ALARM` to alarm-clock/calendar-type apps; if the
     declaration is rejected, remove `USE_EXACT_ALARM` from the permission
     list in `scripts/prepare-native.mjs` and keep `SCHEDULE_EXACT_ALARM`
     with the in-app
     "Alarms & reminders" permission request.)
   - `USE_FULL_SCREEN_INTENT`: restricted on Android 14+ to calling/alarm
     apps. Declare habit alarms as the use case; if rejected, remove the
     permission from `scripts/prepare-native.mjs` — high-importance
     notifications still show heads-up on the
     lock screen with sound/vibration.
   - `POST_NOTIFICATIONS`: runtime permission, requested in-app.
7. Target API level: the generated `android/variables.gradle` targets
   SDK 37 (Capacitor 9 default), above Play's minimum — keep it current as Play
   raises the requirement each year.

---

## Publish on the Apple App Store later

The iOS project is generated in CI (bundle id
`com.vigneshwaran.habitflow`, deployment target iOS 16 — both asserted by
`scripts/prepare-native.mjs`). `.github/workflows/ios-build.yml` verifies it
compiles on every push and uploads an **unsigned** IPA artifact — that file
cannot be installed on a real iPhone; signing is the remaining step.

1. **Apple Developer Program:** https://developer.apple.com/programs —
   **$99/year**. Enrol with the Apple ID that will own the app.
2. In App Store Connect, create the app record with bundle id
   `com.vigneshwaran.habitflow`.
3. Signing: easiest is a Mac with Xcode — generate the project first
   (`npm run cap:prepare:ios && npm run cap:sync`), open
   `ios/App/App.xcodeproj`,
   select your team under Signing & Capabilities (automatic signing), then
   Product → Archive → Distribute App → App Store Connect. No Mac? Use a CI
   signing service (e.g. Codemagic, or GitHub Actions macOS runners with
   `fastlane match` + App Store Connect API key secrets) — the unsigned-build
   workflow is the starting point; add certificate/profile secrets there.
4. Test via **TestFlight** first, then submit for review: screenshots,
   description, privacy policy URL, and App Privacy answers (email + user
   content, linked to identity, not used for tracking).
5. Alarm behaviour on iOS: local notifications with the bundled `alarm.wav`
   sound fire on the lock screen while the app is closed. They respect the
   silent switch/Focus (only Apple-approved Critical Alerts bypass those —
   not available for habit apps), so keep notification sounds on.

---

## Local native development

```bash
# One-time per platform (android/ and ios/ are generated + gitignored):
npm run cap:prepare:android   # cap add android + apply customisations
npm run cap:prepare:ios       # cap add ios + apply customisations

npm run cap:sync     # build web (native mode) + sync into android/ and ios/
npm run cap:android  # open in Android Studio
npm run cap:ios      # open in Xcode (Mac only)
```

To change native customisations (permissions, icons, signing, plist),
edit `scripts/prepare-native.mjs` (and `resources/icon.png` /
`resources/alarm.wav` for artwork/sound) — never hand-edit the generated
`android/`/`ios/` folders, they are recreated from scratch in CI.

Web builds are unaffected: `npm run build` still produces the GitHub Pages
build with base `/habitflow/`; `--mode native` uses relative `./` assets for
the WebView. Supabase URL/anon key come from the same repo variables in CI,
so native and web share accounts and data.

## Known limits

- **Android exact alarms:** Android 13+ denies `SCHEDULE_EXACT_ALARM` by
  default for new installs targeting SDK 33+; the app prompts via system
  settings on first schedule (Capacitor handles this). If the user declines,
  reminders fall back to inexact delivery and may be minutes late.
- **Full-screen intent:** declared in the manifest, but Android 14+ only
  auto-grants it to calling/alarm apps; others need the user to enable it in
  Settings → Apps → HabitFlow → "Full-screen notifications". Without it,
  alarms are heads-up lock-screen notifications with sound/vibration.
- **iOS pending cap:** 64 local notifications max — scheduling is capped at
  60 soonest slots and refreshed on every app open/resume, so heavy repeat
  schedules cover fewer days ahead until the app is opened again.
- **Battery optimisers** (some Android OEMs) can delay/kill background
  alarms; users may need to exempt HabitFlow from battery optimisation.

## If "Allow alarm notifications" seems to do nothing (Android)

If notifications were denied once, Android will not show the Allow prompt
again. The app now detects this and shows guidance in Settings. Manual fix:
phone Settings → Apps → HabitFlow → Notifications → Allow notifications,
and Settings → Apps → HabitFlow → Alarms & reminders → Allow (exact
timing). Return to HabitFlow Settings — the status refreshes automatically
and alarms are re-scheduled.
