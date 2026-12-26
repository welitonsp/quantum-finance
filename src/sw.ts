/// <reference lib="webworker" />
// Service Worker customizado (VitePWA `injectManifest`) — substitui o SW
// gerado (`generateSW`) para receber os avisos (Web Push) no MESMO SW de caching.
//
// Replica fielmente o comportamento do generateSW anterior:
// - precache do app shell (skipWaiting + clientsClaim = registerType autoUpdate);
// - navegação: rede primeiro; /offline.html só quando a rede falha
//   (allowlist /^(?!\/__).*/). Antes o offline.html respondia a TODA navegação
//   fora do precache — ex.: a volta do login Google em /?code=... — e o app
//   mostrava "Sem conexão" mesmo online;
// - runtime caching CacheFirst para Google Fonts (mesmos nomes/expirações).
//
// E adiciona o que o generateSW não permitia:
// - avisos da função lembrete-contas (evento push);
// - notificationclick focando a janela existente ou abrindo o app.

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Parameters<typeof precacheAndRoute>[0];
};

import { clientsClaim, type WorkboxPlugin } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

// ── App shell / caching (paridade com o generateSW anterior) ─────────────────

void self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Navegação fora do precache (ex.: /?code=... na volta do OAuth): busca na
// rede; só sem rede mostra o offline.html.
const navigationNetwork = new NetworkOnly();
registerRoute(
  new NavigationRoute(
    async (options) => {
      try {
        return await navigationNetwork.handle(options);
      } catch {
        return (await matchPrecache('offline.html')) ?? Response.error();
      }
    },
    { allowlist: [/^(?!\/__).*/] },
  ),
);

// Cast: os tipos do workbox declaram callbacks opcionais sem `| undefined`,
// incompatível com exactOptionalPropertyTypes — limitação conhecida upstream.
const expiration = (opts: ConstructorParameters<typeof ExpirationPlugin>[0]): WorkboxPlugin =>
  new ExpirationPlugin(opts) as unknown as WorkboxPlugin;

registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [expiration({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  }),
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-static',
    plugins: [expiration({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  }),
);

// ── Web Push do Supabase (função lembrete-contas) ────────────────────────────

self.addEventListener('push', (event) => {
  let message: { title?: unknown; body?: unknown; page?: unknown } = {};
  try { message = (event.data?.json() ?? {}) as typeof message; } catch { /* aviso sem conteúdo legível */ }
  const text = (value: unknown, fallback: string) => (typeof value === 'string' && value ? value : fallback);
  // O navegador exige mostrar algo a cada aviso recebido.
  event.waitUntil(self.registration.showNotification(text(message.title, 'Quantum Finance'), {
    body: text(message.body, 'Abra o app para conferir.'),
    icon: '/pwa-192x192.png',
    tag: 'quantum-contas',
    data: { page: message.page },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const page = (event.notification.data as { page?: unknown } | null)?.page;
  // Só o nome de uma tela do app; nunca um endereço vindo de fora.
  const url = typeof page === 'string' && /^[a-z-]+$/.test(page) ? `/#/${page}` : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (!('focus' in client)) continue;
        return client.focus()
          .then(focused => (url === '/' ? focused : focused.navigate(url)))
          .catch(() => self.clients.openWindow(url));
      }
      return self.clients.openWindow(url);
    }),
  );
});
