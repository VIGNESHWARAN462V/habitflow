/* HabitFlow service worker: installability + offline starts, without
   serving stale app code. Navigations/index.html are NETWORK-FIRST so a
   new deploy (e.g. alarm code) reaches the installed PWA on the next
   launch instead of one launch later; hashed JS/CSS assets are
   cache-first (immutable per deploy); other same-origin GETs are
   stale-while-revalidate. API/auth traffic (Supabase) is network only. */
const CACHE = 'habitflow-v4';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['./', './manifest.webmanifest', './icons/icon.svg']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase etc.: network only

  const isNavigation =
    request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html');
  const isHashedAsset = /\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css)$/.test(url.pathname);

  if (isNavigation) {
    // Network-first: fresh index.html (pointing at the newest bundle)
    // whenever online; cached shell only as an offline fallback.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('./'))),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached && isHashedAsset) return cached; // Immutable per deploy.
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});

// Allow the page to activate a waiting worker immediately.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/* --- Web Push: real reminders even when the app is closed -------------
   The send-reminders Edge Function sends a JSON payload:
   { title, body, url, habitId }. Tagging per habit means a repeat
   reminder replaces the earlier one instead of stacking. */
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'HabitFlow reminder 🌱';
  const options = {
    body: payload.body || 'Time for your habit. Small steps create big changes.',
    icon: './icons/icon.svg',
    badge: './icons/icon.svg',
    tag: payload.habitId ? `habit-${payload.habitId}` : 'habitflow-reminder',
    renotify: true,
    // As alarm-like as Web Push allows: strong vibration pattern
    // (Android honours this; iOS uses its own notification haptics),
    // and the notification stays until the user interacts with it.
    vibrate: [300, 150, 300, 150, 600],
    requireInteraction: true,
    timestamp: Date.now(),
    actions: [{ action: 'open', title: 'Open HabitFlow' }],
    data: { url: payload.url || './', habitId: payload.habitId || null },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ('focus' in client) {
            if ('navigate' in client) client.navigate(targetUrl).catch(() => {});
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
