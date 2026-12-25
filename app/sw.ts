/// <reference lib="webworker" />
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { CacheExpiration, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist, type RuntimeCaching, type SerwistPlugin } from 'serwist';
import { FORGET_STORED_MESSAGE, isSignInCookie, storageRule, type StorageRule } from '@/lib/pwa/cache-rules';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const DAY = 24 * 60 * 60;

/** False when it cannot be told: browsers without `cookieStore` in workers store nothing that depends on it. */
async function isSignedOut(): Promise<boolean> {
  try {
    const { cookieStore } = self as unknown as { cookieStore: { getAll: () => Promise<{ name?: string }[]> } };
    return !(await cookieStore.getAll()).some(({ name }) => isSignInCookie(name ?? ''));
  } catch {
    return false;
  }
}

/** Stores an answer only when the visitor was signed out both when asking and when the answer came. */
const onlySignedOut: SerwistPlugin = {
  handlerWillStart: async ({ state }) => {
    if (state) state.signedOut = await isSignedOut();
  },
  cacheWillUpdate: async ({ response, state }) =>
    response.status === 200 && state?.signedOut === true && (await isSignedOut()) ? response : null,
};

type Target = Parameters<Extract<RuntimeCaching['matcher'], (...args: never[]) => unknown>>[0];
const has = (...rules: StorageRule[]) => ({ url, sameOrigin }: Target) => rules.includes(storageRule(url, sameOrigin));

/** Next.js asks for the same page as HTML, as data (RSC) and as a prefetch. Kept apart, with the limits of `defaultCache`. */
function pageRules(rule: StorageRule, plugins: SerwistPlugin[]): RuntimeCaching[] {
  const isRsc = ({ request }: Target) => request.headers.get('RSC') === '1';
  const isPrefetch = ({ request }: Target) => request.headers.get('Next-Router-Prefetch') === '1';
  const store = (cacheName: string) =>
    new NetworkFirst({ cacheName, plugins: [new ExpirationPlugin({ maxEntries: 32, maxAgeSeconds: DAY }), ...plugins] });
  return [
    { matcher: (target) => has(rule)(target) && isRsc(target) && isPrefetch(target), handler: store('public-pages-rsc-prefetch') },
    { matcher: (target) => has(rule)(target) && isRsc(target), handler: store('public-pages-rsc') },
    { matcher: has(rule), handler: store('public-pages') },
  ];
}

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: has('public-api'),
      handler: new NetworkFirst({
        cacheName: 'public-answers',
        plugins: [new ExpirationPlugin({ maxEntries: 16, maxAgeSeconds: DAY })],
        networkTimeoutSeconds: 10,
      }),
    },
    ...pageRules('public-page', []),
    ...pageRules('if-signed-out', [onlySignedOut]),
    {
      matcher: has('public-file'),
      handler: new NetworkFirst({
        cacheName: 'public-files',
        plugins: [new ExpirationPlugin({ maxEntries: 32, maxAgeSeconds: 60 * 60 })],
        networkTimeoutSeconds: 10,
      }),
    },
    { matcher: has('never'), handler: new NetworkOnly() },
    // Only `static` addresses get this far.
    ...defaultCache,
  ],
});

serwist.addEventListeners();

/**
 * Where `defaultCache` kept /api/ answers, pages and answers of other sites, also those of a signed-in person,
 * fonts that came from Google, and place names stored under the exact point.
 */
const OLD_CACHES = [
  'apis', 'others', 'pages', 'pages-rsc', 'pages-rsc-prefetch', 'cross-origin', 'next-data', 'static-data-assets',
  'google-fonts-webfonts', 'google-fonts-stylesheets', 'public-apis',
];
const STORED_CACHES = ['public-answers', 'public-pages', 'public-pages-rsc', 'public-pages-rsc-prefetch', 'public-files'];

/** Deletes these caches with the list of addresses kept beside each. */
const forget = (names: string[]) =>
  Promise.all(names.flatMap((name) => [caches.delete(name), new CacheExpiration(name, { maxEntries: 1 }).delete()]));

// Removes what earlier workers stored.
self.addEventListener('activate', (event) => {
  event.waitUntil(forget(OLD_CACHES));
});

self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === FORGET_STORED_MESSAGE) event.waitUntil(forget(STORED_CACHES));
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
