// apura. — service worker mínimo: deixa o app instalável e mostra as notificações (não guarda páginas em cache)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* tudo vai direto para a rede */ });
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l.find((x) => 'focus' in x); if (c) { c.navigate?.(url).catch?.(() => {}); return c.focus(); } return self.clients.openWindow(url); }));
});
// notificação que chega com o app fechado
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data ? e.data.text() : '' }; }
  const url = d.url || '/';
  e.waitUntil(self.registration.showNotification(d.titulo || 'Novidade', { body: d.corpo || '', icon: url.startsWith('/contador') ? '/assets/apura-192.png' : '/assets/cliente-192.png', badge: '/assets/cliente-192.png', tag: d.tag || undefined, data: { url } }));
});
