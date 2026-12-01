// Service worker: deixa o app abrir rápido e funcionar sem internet (só a "casca";
// mensagens e dados sempre vêm do Supabase). Ao publicar uma versão nova, troque VERSAO.
const VERSAO = 'ohmega-v1.4.0';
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

// O servidor manda no formato declarativo (web_push 8030), que o iPhone/Safari mostra sozinho e abre o
// endereço em "navigate" sem passar por aqui. Chrome, Edge e Firefox entregam o mesmo JSON a este evento.
function lerCarga(e) {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { corpo: e.data ? e.data.text() : '' }; }
  const n = d && d.web_push === 8030 && d.notification;
  return n ? { titulo: n.title, corpo: n.body, url: n.navigate, tag: n.tag } : (d || {});
}
// só abre páginas do próprio app
function destinoSeguro(url) {
  try {
    const u = new URL(url || './', self.registration.scope).href;
    return u.startsWith(self.registration.scope) ? u : self.registration.scope;
  } catch (_) { return self.registration.scope; }
}
// número no ícone do app = notificações ainda não abertas (com o app aberto, ele mesmo atualiza o número)
async function contarNoIcone() {
  try {
    if (!self.navigator.setAppBadge) return;
    const n = (await self.registration.getNotifications()).length;
    await (n ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge());
  } catch (_) { /* sem suporte */ }
}

self.addEventListener('push', (e) => {
  const d = lerCarga(e);
  e.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const naTela = janelas.some((c) => c.visibilityState === 'visible' && c.focused);
    if (naTela && !SEMPRE_MOSTRAR) { janelas.forEach((c) => c.postMessage({ tipo: 'push', dados: d })); return; }
    await self.registration.showNotification(d.titulo || 'OHMEGA UFMT', {
      body: d.corpo || '', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', lang: 'pt-BR',
      tag: d.tag || undefined, renotify: !!d.tag, data: { url: destinoSeguro(d.url) },
    });
    await contarNoIcone();
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = destinoSeguro((e.notification.data && e.notification.data.url) || e.notification.navigate);
  e.waitUntil((async () => {
    await contarNoIcone();
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const minha = janelas.find((c) => c.url.startsWith(self.registration.scope));
    if (minha) {
      try { await minha.focus(); minha.postMessage({ tipo: 'abrir', url }); return; } catch (_) { /* abre uma janela nova */ }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('notificationclose', (e) => { e.waitUntil(contarNoIcone()); });
