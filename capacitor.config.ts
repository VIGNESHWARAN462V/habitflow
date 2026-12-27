import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vigneshwaran.habitflow',
  appName: 'HabitFlow',
  webDir: 'dist',
  backgroundColor: '#10101c',
  android: {
    // Allow the WebView to load the Supabase API over HTTPS (default) and
    // keep mixed content blocked.
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: '#10101c',
      showSpinner: false,
    },
    LocalNotifications: {
      // Android status-bar small icon (res/drawable/ic_stat_icon) and the
      // accent colour used for native alarm notifications.
      smallIcon: 'ic_stat_icon',
      iconColor: '#6c4cf1',
      // NOTE: no `sound` here — per-notification sound is set in
      // src/lib/nativeAlarm.ts ('alarm.wav', bundled in both native apps).
    },
  },
};

export default config;
