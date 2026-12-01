// Service worker: deixa o app abrir rápido e funcionar sem internet (só a "casca";
// mensagens e dados sempre vêm do Supabase). Ao publicar uma versão nova, troque VERSAO.
const VERSAO = 'ohmega-v1.3.1';
const ARQUIVOS = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css', 'vendor/supabase.js',
  'js/util.js', 'js/db.js', 'js/demo.js', 'js/ics.js', 'js/app.js',
  'icons/simbolo.png', 'icons/marca.png', 'icons/favicon-64.png', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/badge-96.png',
  'fonts/montserrat-latin-400-normal.woff2', 'fonts/montserrat-latin-500-normal.woff2', 'fonts/montserrat-latin-600-normal.woff2',
  'fonts/montserrat-latin-700-normal.woff2', 'fonts/montserrat-latin-800-normal.woff2', 'fonts/libre-baskerville-latin-400-italic.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// rede primeiro (pega atualizações e o config.js novo); cache só se estiver sem internet
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});

// ---------------------------------------------------------------- notificações push (app fechado)
// iPhone e Safari exigem mostrar uma notificação a cada push; nos outros, se o app está na tela, só avisa a janela.
const SEMPRE_MOSTRAR = /iPhone|iPad|iPod/.test(self.navigator.userAgent)
  || (/Safari/.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(self.navigator.userAgent));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { corpo: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const naTela = janelas.some((c) => c.visibilityState === 'visible' && c.focused);
    if (naTela && !SEMPRE_MOSTRAR) { janelas.forEach((c) => c.postMessage({ tipo: 'push', dados: d })); return; }
    await self.registration.showNotification(d.titulo || 'OHMEGA UFMT', {
      body: d.corpo || '', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
      tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || './' },
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const minha = janelas.find((c) => c.url.startsWith(self.registration.scope));
    if (minha) {
      try { await minha.focus(); minha.postMessage({ tipo: 'abrir', url }); return; } catch (_) { /* abre uma janela nova */ }
    }
    await self.clients.openWindow(url);
  })());
});
