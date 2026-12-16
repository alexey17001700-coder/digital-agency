// === Штаб: Броня — офлайн-кеш оболочки (PWA) ===
// Версия кеша. Поднимай (v1 -> v2 ...), если менял список CORE ниже.
const CACHE = 'shtab-shell-v1';

// Ядро оболочки: кладём в кеш сразу при установке.
const CORE = [
    './',
    './index.html',
    './app.html',
    './style.css',
    './manifest.json',
    './ui.js',
    './agents.js',
    './chat.js',
    './local_ai.js',
    './network.js',
    './office.js',
    './office3d.js',
    './office3d_life.js',
    './figures.js',
    './safe.js',
    './supervisor.js',
    './tutorial.js',
    './voice.js',
    './watchdog.js',
    './zveno_balance.js',
    './autopilot.js',
    './widgets.html'
];

// install: кешируем ядро. Отдельный файл не роняет всю установку.
self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE).then((cache) => {
            return Promise.all(CORE.map((url) => cache.add(url).catch(() => null)));
        }).then(() => self.skipWaiting())
    );
});

// activate: удаляем кеши прошлых версий.
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
            .then(() => self.clients.claim())
    );
});

// fetch: кешируем только свои GET.
self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;

    let url;
    try { url = new URL(req.url); } catch (_e) { return; }
    if (url.origin !== self.location.origin) return;

    // Сверка версии и любые запросы со ?v= — всегда в сеть, мимо кеша.
    if (req.cache === 'no-store' || url.searchParams.has('v')) return;

    // Открытие Штаба: сеть в приоритете, кеш — офлайн-запас.
    if (req.mode === 'navigate') {
        e.respondWith(
            fetch(req)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
                    return res;
                })
                .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
        );
        return;
    }

    // Статика: кеш в приоритете, сеть фоном обновляет.
    e.respondWith(
        caches.match(req).then((cached) => {
            const network = fetch(req)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
                    return res;
                })
                .catch(() => cached);
            return cached || network;
        })
    );
});
