const CACHE_NAME = 'captainnews-v5';
const PRECACHE = [
    '/',
    '/contact',
    '/policy',
    '/manifest.json',
    '/icons/logo.png?v=2',
    '/icons/favicon.png?v=2'
];

self.addEventListener('install', e => {
    e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(PRECACHE)));
    self.skipWaiting();
});

self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', e => {
    const url = new URL(e.request.url);

    // News data: network only
    if (url.href.includes('news.json') || url.href.includes('workers.dev')) {
        e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
        return;
    }

    // CSS και JS: network always (ώστε οι αλλαγές να φαίνονται αμέσως)
    if (url.pathname.startsWith('/src/') || url.pathname.startsWith('/js/')) {
        e.respondWith(fetch(e.request));
        return;
    }

    // HTML: network first, fallback cache
    if (e.request.destination === 'document') {
        e.respondWith(
            fetch(e.request)
                .then(res => {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
                    return res;
                })
                .catch(() => caches.match(e.request))
        );
        return;
    }

    // Εικόνες/fonts: cache first
    if (e.request.destination === 'image' || e.request.destination === 'font') {
        e.respondWith(
            caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
                const clone = res.clone();
                caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
                return res;
            }))
        );
        return;
    }

    // Υπόλοιπα: network first
    e.respondWith(
        fetch(e.request)
            .then(res => {
                const clone = res.clone();
                caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
                return res;
            })
            .catch(() => caches.match(e.request))
    );
});

// ─── Push: new strike alerts (js/push.js subscribes, worker.js sends) ───
// The push has no payload; the text comes from the Worker, so nothing needs
// encrypting and the notification always shows the latest alert.
const WORKER_URL = 'https://captainnews-worker.g-gsmks.workers.dev';

self.addEventListener('push', e => {
    e.waitUntil((async () => {
        let note = { title: 'CaptainNews · Απεργίες', body: 'Νέα ανακοίνωση για απεργία', url: '/apergies' };
        try {
            const res = await fetch(`${WORKER_URL}/push-latest`, { cache: 'no-store' });
            if (res.ok) note = { ...note, ...(await res.json()) };
        } catch { /* show the generic text */ }
        await self.registration.showNotification(note.title, {
            body: note.body,
            icon: '/icons/pwa.png',
            badge: '/icons/favicon.png',
            tag: 'strikes',
            renotify: true,
            data: { url: note.url },
        });
    })());
});

self.addEventListener('notificationclick', e => {
    e.notification.close();
    const path = String(e.notification.data?.url || '/apergies');
    const target = new URL(path.startsWith('/') ? path : '/apergies', self.location.origin).href;
    e.waitUntil((async () => {
        const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
        const open = wins.find(w => w.url.startsWith(target));
        if (open) return open.focus();
        return clients.openWindow(target);
    })());
});
