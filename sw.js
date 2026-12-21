// apura. — service worker mínimo: deixa o app instalável e mostra as notificações (não guarda páginas em cache)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* tudo vai direto para a rede */ });
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l.find((x) => 'focus' in x); return c ? c.focus() : self.clients.openWindow(url); }));
});
