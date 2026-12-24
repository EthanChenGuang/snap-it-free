/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { CacheExpiration, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist } from 'serwist';
import { isApiRequest, isCacheableApiRequest } from '@/lib/pwa/api-cache';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** Where `defaultCache` kept every /api/ answer for a day, also those of a signed-in person. */
const OLD_API_CACHE = 'apis';

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      // Same settings as the /api/ rule in `defaultCache`, which these two entries replace.
      matcher: isCacheableApiRequest,
      handler: new NetworkFirst({
        cacheName: 'public-apis',
        plugins: [new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: 24 * 60 * 60, maxAgeFrom: 'last-used' })],
        networkTimeoutSeconds: 10,
      }),
    },
    { matcher: isApiRequest, handler: new NetworkOnly() },
    ...defaultCache,
  ],
});

serwist.addEventListeners();

// Removes what earlier workers stored, with the list of addresses kept beside it.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([caches.delete(OLD_API_CACHE), new CacheExpiration(OLD_API_CACHE, { maxEntries: 1 }).delete()]),
  );
});

self.addEventListener('push', (event) => {
  const data = event.data?.json() as { title?: string; body?: string; url?: string } | undefined;
  const title = data?.title ?? '零元购';
  const body = data?.body ?? '';
  const url = data?.url ?? '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data?.url as string | undefined) ?? '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client && client.url.includes(url)) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
      return undefined;
    }),
  );
});
