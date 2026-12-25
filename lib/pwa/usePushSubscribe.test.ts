import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
}));

const EDGE_IOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/130.0 Mobile/15E148 Safari/605.1.15';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('requestPushPermissionAndSubscribe on iPhone', () => {
  it('asks for the Home Screen install (not "unsupported") in a browser tab without PushManager', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(EDGE_IOS);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect('PushManager' in window).toBe(false);
    const { requestPushPermissionAndSubscribe } = await import('./usePushSubscribe');
    await expect(requestPushPermissionAndSubscribe()).resolves.toEqual({ ok: false, reason: 'ios_not_ready' });
  });
});

/** A browser that already holds a push device; push services give every new subscription a new address. */
function browserWithDevice(endpoint: string | null) {
  let count = 0;
  const device = (address: string) => ({
    endpoint: address,
    toJSON: () => ({ endpoint: address, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => ((current = null), true)),
  });
  let current: ReturnType<typeof device> | null = endpoint ? device(endpoint) : null;
  const registration = {
    pushManager: { getSubscription: async () => current, subscribe: async () => (current ??= device(`new-${(count += 1)}`)) },
  };
  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration), getRegistration: async () => registration },
  });
  return () => current?.endpoint ?? null;
}

describe('the push device on a shared browser', () => {
  const own = (endpoints: string[], status = 200) =>
    vi.fn(async (_url: string, init?: RequestInit) =>
      new Response(JSON.stringify({ endpoints }), { status: init?.method === 'POST' ? 201 : status }),
    );

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'AAAA');
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(window.navigator, 'serviceWorker');
  });

  it.each([
    ['removes a device that belongs to somebody else', [], 200, null],
    ['keeps their own device', ['old'], 200, 'old'],
    ['keeps the device when the answer is an error', [], 500, 'old'],
  ])('signing in %s', async (_name, endpoints, status, left) => {
    const device = browserWithDevice('old');
    vi.stubGlobal('fetch', own(endpoints, status));
    const { releaseOtherPersonsDevice } = await import('./usePushSubscribe');
    await releaseOtherPersonsDevice();
    expect(device()).toBe(left);
  });

  it.each([[['old'], 200, true], [[], 200, false], [[], 500, null]])('push here is known only when the owner is (%j, %i)', async (endpoints, status, active) => {
    browserWithDevice('old');
    vi.stubGlobal('fetch', own(endpoints, status));
    const { getPushSubscriptionActive } = await import('./usePushSubscribe');
    expect(await getPushSubscriptionActive()).toBe(active);
  });

  it('signing in asks nothing without a device', async () => {
    browserWithDevice(null);
    const fetchMock = own([]);
    vi.stubGlobal('fetch', fetchMock);
    const { releaseOtherPersonsDevice } = await import('./usePushSubscribe');
    await releaseOtherPersonsDevice();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('turning push on never takes over an address that was there before', async () => {
    const device = browserWithDevice('old');
    const fetchMock = own([]);
    vi.stubGlobal('fetch', fetchMock);
    const { requestPushPermissionAndSubscribe } = await import('./usePushSubscribe');
    expect(await requestPushPermissionAndSubscribe()).toEqual({ ok: true });
    expect(device()).toBe('new-1');
    expect(String(fetchMock.mock.lastCall?.[1]?.body)).toContain('new-1');
  });

  it('turning push on again keeps the working device when saving fails', async () => {
    const device = browserWithDevice('old');
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Promise.reject(new Error('offline')) : new Response(JSON.stringify({ endpoints: ['old'] })),
    ));
    const { requestPushPermissionAndSubscribe } = await import('./usePushSubscribe');
    expect(await requestPushPermissionAndSubscribe()).toEqual({ ok: false, reason: 'subscribe_error' });
    expect(device()).toBe('old');
  });

  it('a slow check after signing in leaves a device that was turned on meanwhile', async () => {
    const device = browserWithDevice('old');
    let answer = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => {
      answer = () => resolve(new Response(JSON.stringify({ endpoints: [] })));
    })));
    const { releaseOtherPersonsDevice } = await import('./usePushSubscribe');
    const check = releaseOtherPersonsDevice();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    const { pushManager } = (await navigator.serviceWorker.getRegistration())!;
    await (await pushManager.getSubscription())!.unsubscribe();
    await pushManager.subscribe();
    answer();
    await check;
    expect(device()).toBe('new-1');
  });

  it('gives up when the service worker never starts', async () => {
    browserWithDevice(null);
    Object.defineProperty(window.navigator.serviceWorker, 'ready', { value: new Promise(() => {}) });
    const { requestPushPermissionAndSubscribe } = await import('./usePushSubscribe');
    vi.useFakeTimers();
    const result = requestPushPermissionAndSubscribe();
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();
    expect(await result).toEqual({ ok: false, reason: 'subscribe_error' });
  });

  it('removing the device drops it in the browser even when the server cannot be reached', async () => {
    const device = browserWithDevice('old');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const { unsubscribePush } = await import('./usePushSubscribe');
    await unsubscribePush();
    expect(device()).toBeNull();
  });
});
