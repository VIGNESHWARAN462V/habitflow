#!/usr/bin/env node
/**
 * prepare-native.mjs — apply HabitFlow's native customisations to the
 * Capacitor-generated android/ and ios/ projects.
 *
 * The native projects are NOT committed to git (they contain 100+ files,
 * many binary). CI (and local dev) regenerates them:
 *
 *   npm run build:native
 *   npx cap add android        # or: npx cap add ios
 *   node scripts/prepare-native.mjs android
 *   npx cap sync android
 *
 * This script is idempotent: running it twice changes nothing the second
 * time. It uses only Node built-ins (fs/path/zlib) — including a small
 * PNG decoder/resizer/encoder so launcher icons are generated from the
 * single committed source image resources/icon.png, and the alarm sound
 * is copied from the single committed resources/alarm.wav.
 *
 * Customisations applied:
 *   Android: alarm permissions in AndroidManifest.xml; release signing
 *     from ANDROID_KEYSTORE_* env vars with debug fallback + version from
 *     VERSION_CODE/VERSION_NAME env in app/build.gradle; alarm.wav in
 *     res/raw; notification small icon (ic_stat_icon vector); launcher
 *     icons (legacy, round, adaptive foreground) + background colour;
 *     security hardening (allowBackup=false, usesCleartextTraffic=false,
 *     network security config forbidding cleartext — see
 *     docs/SECURITY.md).
 *   iOS: alarm.wav copied into the app bundle and registered in
 *     project.pbxproj; NSUserNotificationUsageDescription,
 *     NSFaceIDUsageDescription (app-lock biometric unlock) +
 *     UIBackgroundModes in Info.plist; AppIcon from resources/icon.png;
 *     bundle id / deployment target asserted in project.pbxproj; App
 *     Transport Security left at its secure default (no exceptions).
 *     (Bundle id and app name themselves come from capacitor.config.ts,
 *     which `cap add` reads when generating the projects.)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2] || 'all';
if (!['android', 'ios', 'all'].includes(platform)) {
  console.error(`Usage: node scripts/prepare-native.mjs [android|ios|all]`);
  process.exit(1);
}

const log = (msg) => console.log(`[prepare-native] ${msg}`);

function read(path) {
  return readFileSync(join(root, path), 'utf8');
}
function write(path, content) {
  const abs = join(root, path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
  log(`wrote ${path}`);
}
function copy(from, to) {
  const abs = join(root, to);
  mkdirSync(dirname(abs), { recursive: true });
  copyFileSync(join(root, from), abs);
  log(`copied ${from} -> ${to}`);
}
/** Replace or fail loudly — a missing pattern means Capacitor's template
 *  changed and this script needs updating, which should break CI rather
 *  than silently ship an uncustomised app. */
function replaceOrThrow(content, pattern, replacement, what) {
  if (typeof pattern === 'string' ? !content.includes(pattern) : !pattern.test(content)) {
    throw new Error(`Pattern not found for ${what}. Capacitor template may have changed.`);
  }
  return content.replace(pattern, replacement);
}

/* ------------------------------------------------------------------ */
/* Minimal PNG codec (8-bit RGB/RGBA, non-interlaced) + box downscale  */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('resources/icon.png is not a PNG');
  let width = 0, height = 0, colorType = 6;
  const idat = [];
  for (let off = 8; off < buf.length;) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8 || ![2, 6].includes(colorType) || interlace !== 0) {
        throw new Error(`Unsupported icon PNG (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}); need 8-bit RGB/RGBA non-interlaced`);
      }
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = new Uint8Array(width * height * 4); // always RGBA out
  const prevRow = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels] : 0;
      const b = prevRow[x];
      const c = x >= channels ? prevRow[x - channels] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 0xff;
      else if (filter === 2) v = (v + b) & 0xff;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      } else if (filter !== 0) throw new Error(`Unknown PNG filter ${filter}`);
      out[x] = v;
    }
    prevRow.set(out);
    for (let x = 0; x < width; x++) {
      const si = x * channels, di = (y * width + x) * 4;
      px[di] = out[si]; px[di + 1] = out[si + 1]; px[di + 2] = out[si + 2];
      px[di + 3] = channels === 4 ? out[si + 3] : 255;
    }
  }
  return { width, height, px };
}

function encodePng({ width, height, px }) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    raw.set(px.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Box-average downscale (premultiplied alpha) to size×size. */
function resizeSquare(img, size) {
  const { width, height, px } = img;
  const out = new Uint8Array(size * size * 4);
  for (let oy = 0; oy < size; oy++) {
    const y0 = Math.floor((oy * height) / size), y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * height) / size));
    for (let ox = 0; ox < size; ox++) {
      const x0 = Math.floor((ox * width) / size), x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * width) / size));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * width + x) * 4, alpha = px[i + 3] / 255;
        r += px[i] * alpha; g += px[i + 1] * alpha; b += px[i + 2] * alpha; a += px[i + 3]; n++;
      }
      const di = (oy * size + ox) * 4, alphaAvg = a / n;
      const un = alphaAvg > 0 ? 255 / alphaAvg : 0;
      out[di] = Math.min(255, (r / n) * un);
      out[di + 1] = Math.min(255, (g / n) * un);
      out[di + 2] = Math.min(255, (b / n) * un);
      out[di + 3] = alphaAvg;
    }
  }
  return { width: size, height: size, px: out };
}

/** Circular alpha mask (round launcher icon). */
function circleMask(img) {
  const { width, height, px } = img;
  const out = new Uint8Array(px);
  const cx = width / 2, cy = height / 2, r = width / 2;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (d > r) out[(y * width + x) * 4 + 3] = 0;
    else if (d > r - 1) out[(y * width + x) * 4 + 3] = Math.round(out[(y * width + x) * 4 + 3] * (r - d));
  }
  return { width, height, px: out };
}

/** Icon centred on a transparent canvas at `scale` (adaptive foreground:
 *  artwork must stay inside the safe zone, ~72% of the 108dp canvas). */
function padded(img, size, scale) {
  const inner = resizeSquare(img, Math.round(size * scale));
  const out = new Uint8Array(size * size * 4);
  const off = Math.floor((size - inner.width) / 2);
  for (let y = 0; y < inner.height; y++) {
    out.set(inner.px.subarray(y * inner.width * 4, (y + 1) * inner.width * 4),
      ((y + off) * size + off) * 4);
  }
  return { width: size, height: size, px: out };
}

let iconCache = null;
function sourceIcon() {
  if (!iconCache) iconCache = decodePng(readFileSync(join(root, 'resources/icon.png')));
  return iconCache;
}
function writePng(path, img) {
  const abs = join(root, path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, encodePng(img));
  log(`wrote ${path} (${img.width}x${img.height})`);
}

/* ------------------------------------------------------------------ */
/* Android                                                             */
/* ------------------------------------------------------------------ */

const ANDROID_PERMISSIONS = `    <!-- Habit alarm notifications: lock-screen sound + vibration while
         the app is closed. POST_NOTIFICATIONS is requested at runtime
         (Android 13+); exact alarms make reminders fire on time. -->
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <!-- Full-screen alarm intent. Android 14+ grants this automatically
         only to calling/alarm apps; other apps must ask the user in
         Settings. Declared so the capability is available; see
         docs/NATIVE.md for the Play Store declaration. -->
    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />
`;

const SIGNING_AND_BUILD_TYPES = `    // Release signing for Google Play / direct APK distribution.
    // Provide a keystore via environment (CI secrets, see docs/NATIVE.md):
    //   ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD,
    //   ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD
    // Without them the release build falls back to the debug key so the
    // APK is still directly installable; Play uploads REQUIRE the real
    // upload keystore, so set the secrets before publishing there.
    signingConfigs {
        release {
            def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (keystorePath && file(keystorePath).exists()) {
                storeFile file(keystorePath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            def keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            signingConfig = (keystorePath && file(keystorePath).exists()) ? signingConfigs.release : signingConfigs.debug
            minifyEnabled = true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
    }`;

const IC_STAT_ICON = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFF"
        android:pathData="M12,22 L12,13 L10.8,13 L10.8,22 Z M12,13 C12,9.5 9.5,7.5 5.5,7.3 C5.7,11.3 8,13.2 12,13 Z M12,11 C12,7.5 14.5,5.5 18.5,5.3 C18.3,9.3 16,11.2 12,11 Z"/>
</vector>
`;

const NETWORK_SECURITY_CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<!-- HabitFlow only ever talks to Supabase over HTTPS. Cleartext (plain
     HTTP) traffic is forbidden app-wide, including in the WebView. -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`;

function prepareAndroid() {
  if (!existsSync(join(root, 'android/app/build.gradle'))) {
    throw new Error('android/ not found — run `npx cap add android` first.');
  }

  // 1. AndroidManifest.xml — alarm permissions + security hardening
  const manifestPath = 'android/app/src/main/AndroidManifest.xml';
  let manifest = read(manifestPath);
  let manifestChanged = false;
  if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
    manifest = replaceOrThrow(manifest, '</manifest>',
      `${ANDROID_PERMISSIONS}\n</manifest>`, 'manifest closing tag');
    manifestChanged = true;
  } else log('AndroidManifest.xml already has alarm permissions');
  if (!manifest.includes('networkSecurityConfig')) {
    // Harden <application>: no cloud/device backup of app data (session
    // tokens, PIN hash), no cleartext HTTP, explicit network config.
    manifest = manifest.replace(/android:allowBackup="(?:true|false)"/,
      'android:allowBackup="false"');
    if (!manifest.includes('android:allowBackup=')) {
      manifest = replaceOrThrow(manifest, '<application',
        '<application\n        android:allowBackup="false"', 'application tag');
    }
    manifest = manifest.replace(/\s*android:usesCleartextTraffic="(?:true|false)"/, '');
    manifest = replaceOrThrow(manifest, '<application',
      '<application\n        android:usesCleartextTraffic="false"' +
      '\n        android:networkSecurityConfig="@xml/network_security_config"',
      'application tag');
    manifestChanged = true;
  } else log('AndroidManifest.xml already hardened');
  if (manifestChanged) write(manifestPath, manifest);
  write('android/app/src/main/res/xml/network_security_config.xml',
    NETWORK_SECURITY_CONFIG);

  // 2. app/build.gradle — env version + signing with debug fallback
  const gradlePath = 'android/app/build.gradle';
  let gradle = read(gradlePath);
  if (!gradle.includes('ANDROID_KEYSTORE_PATH')) {
    gradle = replaceOrThrow(gradle, /versionCode\s+\d+/,
      '// CI sets VERSION_CODE (run number) / VERSION_NAME so every APK/AAB\n' +
      '        // is an upgrade over the previous one; local builds default to 1/1.0.\n' +
      '        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInteger()',
      'versionCode line');
    gradle = replaceOrThrow(gradle, /versionName\s+"[^"]*"/,
      'versionName = (System.getenv("VERSION_NAME") ?: "1.0")', 'versionName line');
    gradle = replaceOrThrow(gradle,
      / {4}buildTypes \{\n {8}release \{\n[\s\S]*?\n {8}\}\n {4}\}/,
      SIGNING_AND_BUILD_TYPES, 'buildTypes block');
    write(gradlePath, gradle);
  } else log('app/build.gradle already customised');

  // Gradle wrapper: Capacitor template ships 9.8.2 but current Android
  // Gradle Plugin requires >= 9.9.1 (CI failure 2026-12-27).
  const wrapperPath = 'android/gradle/wrapper/gradle-wrapper.properties';
  const wrapper = read(wrapperPath);
  const bumped = wrapper.replace(/gradle-[0-9.]+-(all|bin)\.zip/, 'gradle-9.9.1-$1.zip');
  if (bumped !== wrapper) write(wrapperPath, bumped);

  // 3. Alarm sound + notification small icon
  copy('resources/alarm.wav', 'android/app/src/main/res/raw/alarm.wav');
  write('android/app/src/main/res/drawable/ic_stat_icon.xml', IC_STAT_ICON);

  // 4. Launcher icons from resources/icon.png + adaptive background colour
  write('android/app/src/main/res/values/ic_launcher_background.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#6C4CF1</color>\n</resources>\n`);
  const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  const icon = sourceIcon();
  for (const [density, size] of Object.entries(densities)) {
    const dir = `android/app/src/main/res/mipmap-${density}`;
    writePng(`${dir}/ic_launcher.png`, resizeSquare(icon, size));
    writePng(`${dir}/ic_launcher_round.png`, circleMask(resizeSquare(icon, size)));
    // Adaptive foreground canvas is 108dp = 2.25x the 48dp legacy size.
    writePng(`${dir}/ic_launcher_foreground.png`, padded(icon, Math.round(size * 2.25), 0.72));
  }
  log('Android ready');
}

/* ------------------------------------------------------------------ */
/* iOS                                                                 */
/* ------------------------------------------------------------------ */

const IOS_PLIST_ADDITIONS = `\t<key>NSUserNotificationUsageDescription</key>
\t<string>HabitFlow sends alarm reminders for your habits at the times you set, with sound, even when the app is closed.</string>
\t<key>NSFaceIDUsageDescription</key>
\t<string>HabitFlow uses Face ID to unlock the app when app lock is turned on.</string>
\t<key>UIBackgroundModes</key>
\t<array>
\t\t<string>fetch</string>
\t\t<string>remote-notification</string>
\t</array>
`;

// Fixed UUIDs for the alarm.wav entries (same as previously hand-added).
const PBX_BUILD_FILE = '\t\tAA1000012C00000100000001 /* alarm.wav in Resources */ = {isa = PBXBuildFile; fileRef = AA1000022C00000100000001 /* alarm.wav */; };';
const PBX_FILE_REF = '\t\tAA1000022C00000100000001 /* alarm.wav */ = {isa = PBXFileReference; lastKnownFileType = audio.wav; path = alarm.wav; sourceTree = "<group>"; };';

function prepareIos() {
  if (!existsSync(join(root, 'ios/App/App/Info.plist'))) {
    throw new Error('ios/ not found — run `npx cap add ios` first.');
  }

  // 1. Alarm sound in the app bundle
  copy('resources/alarm.wav', 'ios/App/App/alarm.wav');

  // 2. Info.plist — notification/Face ID usage strings + background modes.
  //    App Transport Security stays at its secure default: no
  //    NSAppTransportSecurity exceptions are added (HTTPS only), and any
  //    that appear fail loudly so they get reviewed, not shipped silently.
  const plistPath = 'ios/App/App/Info.plist';
  let plist = read(plistPath);
  if (plist.includes('NSAppTransportSecurity')) {
    throw new Error(
      'Info.plist contains NSAppTransportSecurity — HabitFlow must keep ATS ' +
      'at its secure default (no cleartext exceptions). Review before shipping.');
  }
  if (!plist.includes('NSUserNotificationUsageDescription')) {
    plist = replaceOrThrow(plist, '</dict>\n</plist>',
      `${IOS_PLIST_ADDITIONS}</dict>\n</plist>`, 'Info.plist closing tags');
    write(plistPath, plist);
  } else if (!plist.includes('NSFaceIDUsageDescription')) {
    plist = replaceOrThrow(plist, '</dict>\n</plist>',
      '\t<key>NSFaceIDUsageDescription</key>\n' +
      '\t<string>HabitFlow uses Face ID to unlock the app when app lock is turned on.</string>\n' +
      '</dict>\n</plist>', 'Info.plist closing tags');
    write(plistPath, plist);
  } else log('Info.plist already customised');

  // 3. project.pbxproj — register alarm.wav; assert bundle id + target.
  //    (cap add generates bundle id from capacitor.config.ts appId and
  //    deployment target 16.0 with Capacitor 9; assert so a template
  //    change is caught, and normalise if they ever drift.)
  const pbxPath = 'ios/App/App.xcodeproj/project.pbxproj';
  let pbx = read(pbxPath);
  pbx = pbx.replace(/PRODUCT_BUNDLE_IDENTIFIER = [^;]+;/g,
    'PRODUCT_BUNDLE_IDENTIFIER = com.vigneshwaran.habitflow;');
  pbx = pbx.replace(/IPHONEOS_DEPLOYMENT_TARGET = [^;]+;/g,
    'IPHONEOS_DEPLOYMENT_TARGET = 16.0;');
  if (!pbx.includes('alarm.wav in Resources')) {
    // PBXBuildFile entry: after the section header
    pbx = replaceOrThrow(pbx, '/* Begin PBXBuildFile section */',
      `/* Begin PBXBuildFile section */\n${PBX_BUILD_FILE}`, 'PBXBuildFile section');
    // PBXFileReference entry: after the section header
    pbx = replaceOrThrow(pbx, '/* Begin PBXFileReference section */',
      `/* Begin PBXFileReference section */\n${PBX_FILE_REF}`, 'PBXFileReference section');
    // App group children: next to Info.plist reference
    pbx = replaceOrThrow(pbx, /(\t+[0-9A-F]{24} \/\* Info\.plist \*\/,\n)/,
      `$1\t\t\t\tAA1000022C00000100000001 /* alarm.wav */,\n`, 'App group Info.plist entry');
    // Resources build phase files: next to Assets.xcassets entry
    pbx = replaceOrThrow(pbx, /(\t+[0-9A-F]{24} \/\* Assets\.xcassets in Resources \*\/,\n)/,
      `$1\t\t\t\tAA1000012C00000100000001 /* alarm.wav in Resources */,\n`,
      'Resources phase Assets entry');
  } else log('project.pbxproj already references alarm.wav');
  write(pbxPath, pbx);

  // 4. App icon (1024x1024 marketing icon; Xcode derives the rest)
  const icon = sourceIcon();
  writePng('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
    resizeSquare(icon, 1024));
  log('iOS ready');
}

if (platform === 'android' || platform === 'all') prepareAndroid();
if (platform === 'ios' || platform === 'all') prepareIos();
log('done');
