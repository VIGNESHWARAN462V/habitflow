import { supabase } from './supabase';

/**
 * Real Web Push notifications (work even when the app is closed).
 *
 * Flow: the user enables push in Settings -> we ask Notification permission,
 * subscribe through the service worker's PushManager with the VAPID public
 * key, and store the subscription in Supabase `push_subscriptions` (RLS:
 * own rows only). A Supabase Edge Function (`send-reminders`), triggered
 * every minute by pg_cron, sends pushes at each habit's reminder time in
 * the owner's timezone. See supabase/push-setup.sql and the README.
 *
 * Push only works in Supabase mode (subscriptions must live server-side)
 * and only when VITE_VAPID_PUBLIC_KEY is configured at build time. On
 * iPhone/iPad, Web Push additionally requires iOS 16.4+ and the app
 * installed to the Home Screen (standalone display mode).
 */

const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

export type PushState =
  | 'unsupported' // browser lacks Notification / service worker / PushManager
  | 'demo' // demo mode or VAPID key not configured: push unavailable
  | 'ios-install-required' // iOS Safari tab: must Add to Home Screen first
  | 'denied' // notification permission blocked
  | 'default' // permission not asked yet, not subscribed
  | 'not-subscribed' // permission granted (or askable) but no subscription
  | 'subscribed';

export function isPushConfigured(): boolean {
  return Boolean(supabase && vapidPublicKey);
}

/** True on iPhone/iPad (including iPadOS reporting as Mac with touch). */
export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

/** True when running as an installed app (Home Screen / standalone). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    // In production main.tsx registers sw.js; ready resolves with that
    // registration. In dev there is no SW, so this may never resolve with
    // an active worker — guard with getRegistration first.
    const existing = await navigator.serviceWorker.getRegistration();
    if (!existing) return null;
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export async function getPushState(): Promise<PushState> {
  if (!isPushConfigured()) return 'demo';
  if (isIOS() && !isStandalone()) return 'ios-install-required';
  if (!isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const registration = await getRegistration();
  if (!registration) return 'unsupported';
  try {
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) return 'subscribed';
  } catch {
    /* fall through */
  }
  return Notification.permission === 'default' ? 'default' : 'not-subscribed';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return window.btoa(binary);
}

/**
 * Ask permission, subscribe this device, and save the subscription to
 * Supabase so the reminder Edge Function can reach it. Throws with a
 * user-readable message on failure.
 */
export async function subscribeToPush(userId: string): Promise<PushState> {
  if (!supabase || !vapidPublicKey) {
    throw new Error('Push notifications need Supabase accounts (not available in demo mode).');
  }
  if (isIOS() && !isStandalone()) {
    throw new Error('On iPhone, add HabitFlow to your Home Screen first, then enable push from the installed app.');
  }
  if (!isPushSupported()) {
    throw new Error('This browser does not support push notifications.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return permission === 'denied' ? 'denied' : 'default';
  }
  const registration = await getRegistration();
  if (!registration) {
    throw new Error('Service worker is not active yet. Reload the app and try again.');
  }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
  });
  const json = subscription.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: json.keys?.p256dh ?? arrayBufferToBase64(subscription.getKey('p256dh')),
      auth: json.keys?.auth ?? arrayBufferToBase64(subscription.getKey('auth')),
      user_agent: navigator.userAgent,
      timezone: deviceTimezone(),
    },
    { onConflict: 'endpoint' },
  );
  if (error) throw new Error(error.message);
  return 'subscribed';
}

/** Remove this device's subscription row and unsubscribe locally. */
export async function unsubscribeFromPush(userId: string): Promise<PushState> {
  const registration = await getRegistration();
  const subscription = registration
    ? await registration.pushManager.getSubscription().catch(() => null)
    : null;
  if (supabase && subscription) {
    await supabase
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint', subscription.endpoint);
  }
  if (subscription) {
    await subscription.unsubscribe().catch(() => false);
  }
  return getPushState();
}
