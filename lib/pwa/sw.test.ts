import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORGET_STORED_MESSAGE } from './cache-rules';
import type { RouteHandlerCallbackOptions, RuntimeCaching, Strategy } from 'serwist';

// Runs app/sw.ts itself, with a cache and a network in memory: what is on the device after an answer, and what comes back offline.
const worker = vi.hoisted(() => ({ rules: [] as RuntimeCaching[], forgotten: [] as string[], limits: [] as object[] }));
vi.mock('serwist', async (original) => {
  const real = await original<typeof import('serwist')>();
  return {
    ...real,
    Serwist: class {
      constructor(options: { runtimeCaching: RuntimeCaching[] }) {
        worker.rules = options.runtimeCaching;
      }
      addEventListeners() {}
    },
    // Both keep dates in IndexedDB, which jsdom does not have.
    ExpirationPlugin: class {
      constructor(options: object) {
        worker.limits.push(options);
      }
    },
    CacheExpiration: class {
      constructor(private name: string) {}
      async delete() {
        worker.forgotten.push(this.name);
      }
    },
  };
});

const APP = 'https://app.test';
const SUPABASE = 'https://abcdefghijklmnopqrst.supabase.co';
const LISTING = '/listing/550e8400-e29b-41d4-a716-446655440000';
const listeners = new Map<string, (event: { waitUntil: (done: Promise<unknown>) => void }) => void>();
let device: Map<string, Map<string, Response>>;
let online: boolean;
let cookies: string[] | null;
let whileAnswering: () => void;

const stored = () => [...device].flatMap(([name, entries]) => [...entries.keys()].map((url) => `${name} ${url.replace(APP, '')}`));

/** Finds the rule for a GET the way the worker's router does: the first one that matches decides. */
function route(address: string, headers: Record<string, string> = {}) {
  const url = new URL(address, APP);
  const request = new Request(url, { headers });
  const sameOrigin = url.origin === APP;
  const pending: Promise<unknown>[] = [];
  const event = { waitUntil: (done: Promise<unknown>) => pending.push(done), request } as unknown as ExtendableEvent;
  const rule = worker.rules.find(({ matcher }) => {
    if (typeof matcher === 'function') return matcher({ url, sameOrigin, request, event });
    const match = new RegExp(matcher as RegExp).exec(url.href);
    return match && (sameOrigin || match.index === 0);
  });
  if (!rule) throw new Error(`no rule for ${address}`);
  const options = { url, request, event, params: undefined } as unknown as RouteHandlerCallbackOptions;
  return { handler: rule.handler as Strategy, options, pending };
}

async function ask(address: string, headers: Record<string, string> = {}): Promise<string> {
  const { handler, options, pending } = route(address, headers);
  const [answer, done] = handler.handleAll(options as never);
  const text = await answer.then((response) => response.text(), () => 'failed');
  await done.catch(() => {});
  await Promise.all(pending);
  return text;
}

beforeAll(async () => {
  // `defaultCache` stores nothing in development builds.
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', '');
  vi.spyOn(self, 'addEventListener').mockImplementation((type: string, listener: unknown) => void listeners.set(type, listener as never));
  vi.stubGlobal('FetchEvent', class {});
  vi.stubGlobal('caches', {
    open: async (name: string) => {
      const entries = device.get(name) ?? device.set(name, new Map()).get(name)!;
      const key = (request: Request | string) => (typeof request === 'string' ? request : request.url);
      return {
        match: async (request: Request) => entries.get(key(request))?.clone(),
        put: async (request: Request, response: Response) => void entries.set(key(request), response),
        delete: async (request: Request) => entries.delete(key(request)),
        keys: async () => [...entries.keys()].map((url) => new Request(url)),
      };
    },
    match: async (request: Request, { cacheName }: { cacheName: string }) => device.get(cacheName)?.get(request.url)?.clone(),
    delete: async (name: string) => device.delete(name),
    keys: async () => [...device.keys()],
  });
  vi.stubGlobal('fetch', async (request: Request) => {
    if (!online) throw new TypeError('offline');
    whileAnswering();
    return new Response(`answer for ${request.url}`);
  });
  vi.stubGlobal('cookieStore', {
    getAll: async () => {
      if (!cookies) throw new Error('not in this browser');
      return cookies.map((name) => ({ name }));
    },
  });
  await import('@/app/sw');
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => {
  device = new Map();
  online = true;
  cookies = [];
  whileAnswering = () => {};
});

const RSC = { RSC: '1' };
const PREFETCH = { RSC: '1', 'Next-Router-Prefetch': '1' };

describe('the service worker', () => {
  it.each([
    '/api/alerts', '/api/favorites', '/api/user/marketing-consent', '/api/something-new', '/post/manage', '/messages/abc', '/admin', '/new-page', '/list',
    '/?onboarding=resume&code=1', '/auth/callback?code=1', `${SUPABASE}/rest/v1/listings_public?select=id`, `${SUPABASE}/auth/v1/user`, 'https://example.com/a.jpg',
  ])('stores nothing of %s and has nothing to replay', async (address) => {
    for (const headers of [{}, RSC, PREFETCH]) {
      expect(await ask(address, headers)).toContain('answer for');
      expect(stored()).toEqual([]);
      online = false;
      expect(await ask(address, headers)).toBe('failed');
      online = true;
    }
  });

  it.each([
    ['/api/onboarding/summary', {}, 'public-answers'],
    ['/', {}, 'public-pages'],
    ['/settings', RSC, 'public-pages-rsc'],
    ['/favorites', PREFETCH, 'public-pages-rsc-prefetch'],
    ['https://images.sbito.it/a', {}, 'public-files'],
  ])('stores %s and answers with it offline', async (address, headers, cache) => {
    const answer = await ask(address, headers);
    expect(stored()).toEqual([`${cache} ${address}`]);
    online = false;
    expect(await ask(address, headers)).toBe(answer);
  });

  it.each([
    ['/_next/static/chunks/a.js', 'next-static-js-assets'],
    ['/icons/icon-192.png', 'static-image-assets'],
  ])('leaves %s to the default rules', (address, cache) => {
    expect(route(address).handler.cacheName).toBe(cache);
  });

  describe('a listing page', () => {
    it('is stored for a visitor who is signed out', async () => {
      cookies = ['theme', 'sb-x-auth-token-code-verifier'];
      await ask(LISTING);
      expect(stored()).toEqual([`public-pages ${LISTING}`]);
    });

    it.each<[string, () => void]>([
      ['signed in', () => (cookies = ['sb-x-auth-token.0'])],
      ['signed out while the answer was on its way', () => {
        cookies = ['sb-x-auth-token'];
        whileAnswering = () => (cookies = []);
      }],
      ['signed in while the answer was on its way', () => (whileAnswering = () => (cookies = ['sb-x-auth-token']))],
      ['in a browser that does not tell', () => (cookies = null)],
    ])('is not stored for a visitor who is %s', async (_name, arrange) => {
      for (const headers of [{}, RSC, PREFETCH]) {
        cookies = [];
        whileAnswering = () => {};
        arrange();
        expect(await ask(LISTING, headers)).toContain('answer for');
      }
      expect(stored()).toEqual([]);
    });
  });

  it('deletes what earlier workers stored when it takes over, and keeps the rest', async () => {
    const old = ['apis', 'others', 'pages', 'pages-rsc', 'pages-rsc-prefetch', 'cross-origin', 'google-fonts-webfonts', 'google-fonts-stylesheets', 'public-apis'];
    for (const name of [...old, 'public-pages', 'next-static-js-assets']) device.set(name, new Map());
    const pending: Promise<unknown>[] = [];
    listeners.get('activate')!({ waitUntil: (done) => pending.push(done) });
    await Promise.all(pending);
    expect([...device.keys()]).toEqual(['public-pages', 'next-static-js-assets']);
    expect(worker.forgotten).toEqual(expect.arrayContaining(old));
  });

  it('counts the age of a copy from when it was stored, not from its last use', () => {
    expect(worker.limits.length).toBeGreaterThan(2);
    for (const limit of worker.limits) expect(limit).not.toHaveProperty('maxAgeFrom');
  });

  it('forgets stored pages, place names and photos when the app asks, and keeps its own files', async () => {
    await ask('/settings');
    await ask('/api/geo/reverse?lat=45.439&lng=12.335&lang=it');
    await ask('https://images.sbito.it/a');
    device.set('next-static-js-assets', new Map());
    const pending: Promise<unknown>[] = [];
    const message = (data: unknown) => listeners.get('message')!({ data, waitUntil: (done: Promise<unknown>) => pending.push(done) } as never);
    message({ type: 'something else' });
    expect(pending).toEqual([]);
    message({ type: FORGET_STORED_MESSAGE });
    await Promise.all(pending);
    expect([...device.keys()]).toEqual(['next-static-js-assets']);
    expect(worker.forgotten).toEqual(expect.arrayContaining(['public-answers', 'public-pages', 'public-files']));
  });
});
