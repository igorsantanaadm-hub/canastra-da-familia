// Service Worker — Canastra da Família
// Guarda os arquivos do aplicativo para uso offline. Os dados (partidas)
// ficam no IndexedDB e as chamadas ao Supabase nunca são armazenadas aqui.
//
// VERSION é trocada automaticamente na publicação (workflow pages.yml) pelo
// código do commit, para que todo celular baixe a versão nova. Localmente
// fica 'dev'.
const VERSION = 'dev';
const CACHE = `canastra-${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './vendor/supabase.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './js/app.js',
  './js/auth.js',
  './js/components.js',
  './js/config.js',
  './js/db.js',
  './js/export.js',
  './js/format.js',
  './js/photo.js',
  './js/remote.js',
  './js/rules.js',
  './js/stats.js',
  './js/store.js',
  './js/sync.js',
  './js/theme.js',
  './js/ui.js',
  './js/views/family.js',
  './js/views/home.js',
  './js/views/login.js',
  './js/views/matchDetail.js',
  './js/views/matches.js',
  './js/views/newMatch.js',
  './js/views/ranking.js',
  './js/views/scoreboard.js',
  './js/views/stats.js',
  './js/views/syncView.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' evita pegar arquivos antigos do cache HTTP do navegador.
    await cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })));
    // Primeira instalação: ativa imediatamente.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('canastra-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Apenas arquivos do próprio app; Supabase e outros domínios passam direto.
  if (url.origin !== self.location.origin) return;

  // Navegação: devolve o index.html do cache (funciona offline).
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await Promise.race([
          fetch(req),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
        ]);
        if (fresh.ok) cache.put('./index.html', fresh.clone());
        return fresh;
      } catch {
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  // Demais arquivos: cache primeiro (versão fixa), rede como reserva.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch {
      return Response.error();
    }
  })());
});
