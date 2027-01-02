/* Diverse Universe — offline service worker.
   Caches the app itself so it opens with no connection.
   Never touches AI requests (other websites) — those always go straight to the network. */
const CACHE = 'diverse-universe-v239';
// Kept small so the first visit is quick. The reading fonts are saved the first time someone picks one
const APP_FILES = [
  './',
  './manifest.webmanifest',
  './icons/maxi-192.png',
  './icons/maxi.svg',
  './icons/maxi-apple-touch-icon.png',
  './icons/maxi-favicon-32.png',
  './fonts/DMSans.woff2'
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

// On a weak signal, waiting for the network can leave a blank screen. After 4 seconds, open the saved copy
// and let the newer one finish in the background for next time
const OPEN_WAIT = 4000;
async function openApp(event, req) {
  const saved = await caches.match('./');
  const network = fetch(req).then(async (res) => {
    if (res.ok) await (await caches.open(CACHE)).put('./', res.clone());
    return res;
  });
  event.waitUntil(network.catch(() => {}));
  if (!saved) return network;
  const slow = new Promise((done) => setTimeout(() => done(saved), OPEN_WAIT));
  return Promise.race([network.then((res) => (res.ok ? res : saved)).catch(() => saved), slow]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // AI calls etc. are left alone

  // Opening the app: try the network for the newest version, fall back to the saved copy offline
  if (req.mode === 'navigate') {
    // Other pages (reply pages, privacy) are left to the network so they never replace the app's saved copy
    if (!/\/(index\.html)?$/.test(url.pathname)) return;
    event.respondWith(openApp(event, req));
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
const REMINDER_URL = 'https://rhozzzyfucjcswpienpb.supabase.co/functions/v1/reminder';
// Which task a reminder is about: its tag is t:<task>:<time>. A snoozed one carries that tag in its link
function taskOf(tag, url) {
  let from = String(tag || '');
  if (from === 'snooze') try { from = new URL(url || './', self.registration.scope).searchParams.get('task') || ''; } catch (e) { from = ''; }
  const m = /^t:(.+):\d{2}:\d{2}$/.exec(from);
  return m ? { id: m[1], tag: from } : null;
}
function actionsFor(tag, url) {
  if (taskOf(tag, url)) return [{ action: 'tick', title: 'Done' }, { action: 'snooze', title: 'Snooze 15 min' }];
  if (['morning', 'midday', 'comeback', 'snooze'].includes(tag)) return [{ action: 'focus', title: 'Start focus' }, { action: 'snooze', title: 'Snooze 15 min' }];
  if (tag === 'timer') return [{ action: 'done', title: 'Mark it done' }, { action: 'focus', title: 'Another block' }];
  if (tag === 'admin') return [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 15 min' }];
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
      icon: './icons/maxi-192.png',
      badge: './icons/maxi-badge-96.png',
      tag: data.tag || 'nudge',
      renotify: !!data.renotify,
      silent: !!data.silent,
      actions: actionsFor(data.tag, data.url),
      data: { url: data.url || './', title, body: data.body || '', tag: data.tag || 'nudge' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  if (event.action === 'snooze') {
    // Ask the server to send this again later; nothing opens
    event.waitUntil(self.registration.pushManager.getSubscription().then((sub) => sub && fetch(REMINDER_URL, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'snooze', endpoint: sub.endpoint, minutes: 15, title: d.title, body: d.body, tag: (taskOf(d.tag, d.url) || {}).tag || '' })
    })).catch(() => {}));
    return;
  }
  const task = taskOf(d.tag, d.url);
  if (event.action === 'tick' && task) {
    // Ticked off without opening the app. If the app is open it catches up straight away; if we can't reach the server, open it and tick there
    event.waitUntil(self.registration.pushManager.getSubscription().then((sub) => fetch(REMINDER_URL, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'done', endpoint: sub.endpoint, tag: task.tag })
    })).then((r) => { if (!r.ok) throw new Error('not saved'); return self.clients.matchAll({ type: 'window', includeUncontrolled: true }); })
      .then((list) => list.forEach((c) => c.postMessage({ ticked: true })))
      .catch(() => {
        const go = `?do=tick&id=${encodeURIComponent(task.id)}`;
        return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
          const c = list.find((x) => x.url.startsWith(self.registration.scope) && 'focus' in x);
          if (c) { c.postMessage({ go }); return c.focus(); }
          return self.clients.openWindow(new URL(go, self.registration.scope).href);
        });
      }));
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
  // Always open the app at the address this device uses, whichever address the reminder names
  const named = new URL(d.url || './', self.registration.scope);
  const target = new URL('./' + named.search + named.hash, self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
          if (target.includes('#mood')) c.postMessage({ open: 'mood' });
          if (target.includes('#pulse')) c.postMessage({ open: 'pulse' });
          if (target.includes('#replies')) c.postMessage({ open: 'replies' }); if (target.includes('plans=shared')) c.postMessage({ open: 'shared', list: named.searchParams.get('list') || '' });
          if (target.includes('plans=invite')) c.postMessage({ open: 'withme', kind: 'invite', tok: named.searchParams.get('ev') || '' });
          if (target.includes('plans=costs')) c.postMessage({ open: 'costs', tok: named.searchParams.get('g') || '' });
          if (target.includes('plans=withme')) c.postMessage({ open: 'withme', kind: 'list', tok: named.searchParams.get('list') || '' });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
