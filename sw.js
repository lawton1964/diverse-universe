/* Diverse Universe — offline service worker.
   Caches the app itself so it opens with no connection.
   Never touches AI requests (other websites) — those always go straight to the network. */
const CACHE = 'diverse-universe-v111';
const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/rabbit-icon-192.png',
  './icons/rabbit-icon-512.png',
  './icons/rabbit-icon-maskable-512.png',
  './icons/rabbit-apple-touch-icon.png',
  './icons/rabbit-favicon-32.png',
  './fonts/DMSans.woff2',
  './fonts/lexend-latin-400-normal.woff2',
  './fonts/lexend-latin-600-normal.woff2',
  './fonts/lexend-latin-700-normal.woff2',
  './fonts/opendyslexic-latin-400-normal.woff2',
  './fonts/opendyslexic-latin-700-normal.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // AI calls etc. are left alone

  // Opening the app: try the network for the newest version, fall back to the saved copy offline
  if (req.mode === 'navigate') {
    // Other pages (reply pages, privacy) are left to the network so they never replace the app's saved copy
    if (!/\/(index\.html)?$/.test(url.pathname)) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Icons and other files: serve the saved copy straight away, refresh it in the background
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

/* Gentle nudges: show what the server sends, and open the app when tapped */
// Buttons on a notification, by kind of nudge
const NUDGES_URL = 'https://rhozzzyfucjcswpienpb.supabase.co/functions/v1/nudges';
function actionsFor(tag) {
  if (['morning', 'midday', 'comeback', 'snooze'].includes(tag)) return [{ action: 'focus', title: 'Start focus' }, { action: 'snooze', title: 'Snooze 15 min' }];
  if (tag === 'timer') return [{ action: 'done', title: 'Mark it done' }, { action: 'focus', title: 'Another block' }];
  if (String(tag || '').startsWith('t:') || tag === 'admin') return [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 15 min' }];
  if (tag === 'break') return [{ action: 'break', title: 'Take 5' }, { action: 'snooze', title: 'In 15 min' }];
  if (tag === 'dive') return [{ action: 'back', title: 'Back to my one thing' }, { action: 'snooze', title: '15 more min' }];
  return [];
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Diverse Universe';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'A gentle nudge from Diverse Universe.',
      icon: './icons/rabbit-icon-192.png',
      badge: './icons/rabbit-icon-192.png',
      tag: data.tag || 'nudge',
      renotify: false,
      actions: actionsFor(data.tag),
      data: { url: data.url || './', title, body: data.body || '', tag: data.tag || 'nudge' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  if (event.action === 'snooze') {
    // Ask the server to send this again later; nothing opens
    event.waitUntil(self.registration.pushManager.getSubscription().then((sub) => sub && fetch(NUDGES_URL, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'snooze', endpoint: sub.endpoint, minutes: 15, title: d.title, body: d.body })
    })).catch(() => {}));
    return;
  }
  const GO = { focus: '?do=focus', done: '?do=done', back: '?do=today', break: '?do=break' };
  if (GO[event.action]) {
    const url = new URL(GO[event.action], self.registration.scope).href;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) { c.postMessage({ go: GO[event.action] }); return c.focus(); }
      }
      return self.clients.openWindow(url);
    }));
    return;
  }
  const target = new URL(d.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
          if (target.includes('#mood')) c.postMessage({ open: 'mood' });
          if (target.includes('#pulse')) c.postMessage({ open: 'pulse' });
          if (target.includes('#replies')) c.postMessage({ open: 'replies' });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
