import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFavoriteIds, readUnsent, writeFavoriteIds } from './storage';

const auth = vi.hoisted(() => ({
  userId: null as string | null,
  error: null as Error | null,
  listeners: new Set<(event: string, session: unknown) => void>(),
}));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => true }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: auth.userId && !auth.error ? { user: { id: auth.userId } } : null }, error: auth.error }),
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        auth.listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => auth.listeners.delete(listener) } } };
      },
    },
  }),
}));

import {
  __resetFavoritesStoreForTests as reset,
  getFavoritesSnapshot,
  refreshFavorites,
  removeFavorite,
  startFavorites,
  subscribeFavorites,
  toggleFavorite,
} from './store';

const id = (n: number) => `550e8400-e29b-41d4-a716-${String(n).padStart(12, '0')}`;
const [X, Y, Z, GONE] = [id(1), id(2), id(3), id(9)];

/** The server: one set of ids per account. Every request belongs to the person whose session cookie is there on arrival. */
const accounts = new Map<string, Set<string>>();
let log: string[];
let fail: Set<string>; // 'GET', 'POST', 'DELETE': 500; 'offline': no answer at all
let hold: Promise<void> | null;
const account = (user: string) => accounts.get(user) ?? accounts.set(user, new Set()).get(user)!;

const server = vi.fn(async (input: string, init: RequestInit = {}) => {
  const method = init.method ?? 'GET';
  const url = new URL(input, 'https://x.test');
  if (hold) await hold;
  if (fail.has('offline')) throw new TypeError('offline');
  log.push(method);
  if (fail.has(method)) return new Response('{"error":"boom"}', { status: 500 });
  const user = auth.userId;
  if (!user) return new Response('{}', { status: 401 });
  if (method === 'GET') return Response.json({ userId: user, listingIds: [...account(user)] });
  const body = init.body ? (JSON.parse(String(init.body)) as { owner: string; listingIds: string[] }) : null;
  if ((body?.owner ?? url.searchParams.get('owner')) !== user) return new Response('{}', { status: 409 });
  if (method === 'DELETE') account(user).delete(url.searchParams.get('listingId')!);
  else for (const one of body!.listingIds) if (one !== GONE) account(user).add(one);
  return Response.json({ ok: true });
});

const shown = () => [...getFavoritesSnapshot().favoriteIds].sort();
const settle = () => vi.waitFor(async () => {
  const before = log.length;
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(log.length).toBe(before);
});
const open = async (withHearts = true) => {
  if (withHearts) subscribeFavorites(() => {});
  else startFavorites();
  await settle();
};
/** A full page load: memory is gone, the device's storage stays. */
const reload = async (withHearts = true) => {
  reset();
  await open(withHearts);
};
const become = async (user: string | null) => {
  auth.userId = user;
  for (const listener of auth.listeners) listener(user ? 'SIGNED_IN' : 'SIGNED_OUT', user ? { user: { id: user } } : null);
  await settle();
};

beforeEach(() => {
  localStorage.clear();
  accounts.clear();
  auth.userId = null;
  auth.error = null;
  auth.listeners.clear();
  log = [];
  fail = new Set();
  hold = null;
  server.mockClear();
  vi.stubGlobal('fetch', server);
  reset();
});
afterEach(() => vi.unstubAllGlobals());

describe('items saved without an account', () => {
  it.each([true, false])('reach the account at sign-in, sent before the list is read (page with hearts: %s)', async (hearts) => {
    account('A').add(Y);
    writeFavoriteIds([X]);
    auth.userId = 'A';
    await open(hearts);
    expect([...account('A')].sort()).toEqual([X, Y]);
    expect(log).toEqual(hearts ? ['POST', 'GET'] : ['POST']);
    expect(readFavoriteIds()).toEqual([]);
    expect(readUnsent('A')).toEqual({});
    if (hearts) expect(shown()).toEqual([X, Y]);
  });

  it('also when the person signs in on an open page', async () => {
    writeFavoriteIds([X]);
    await open();
    expect(shown()).toEqual([X]);
    await become('A');
    expect([...account('A')]).toEqual([X]);
    expect(shown()).toEqual([X]);
  });

  it('stay, shown, when the server refuses them, and are sent on the next visit', async () => {
    account('A').add(Y);
    writeFavoriteIds([X]);
    auth.userId = 'A';
    fail.add('POST');
    await open();
    expect(shown()).toEqual([X, Y]);
    fail.clear();
    await reload();
    expect([...account('A')].sort()).toEqual([X, Y]);
  });

  it('survive a reload while they are being sent', async () => {
    writeFavoriteIds([X]);
    auth.userId = 'A';
    hold = new Promise(() => {}); // never answers
    subscribeFavorites(() => {});
    await vi.waitFor(() => expect(server).toHaveBeenCalled());
    hold = null;
    await reload();
    expect([...account('A')]).toEqual([X]);
  });

  it('belong to the person who signed in, once they did', async () => {
    writeFavoriteIds([X]);
    auth.userId = 'A';
    fail.add('POST');
    await open();
    await become(null);
    expect(shown()).toEqual([]);
    fail.clear();
    await become('B');
    expect([...account('B')]).toEqual([]);
    expect(shown()).toEqual([]);
    await become('A');
    expect([...account('A')]).toEqual([X]);
  });

  it('are sent in portions the server accepts, without ids it never could', async () => {
    writeFavoriteIds(['not-an-id', ...Array.from({ length: 60 }, (_, n) => id(1000 + n))]);
    auth.userId = 'A';
    await open(false);
    const sizes = server.mock.calls.map(([, init]) => (JSON.parse(String(init!.body)) as { listingIds: string[] }).listingIds.length);
    expect(sizes).toEqual([50, 10]);
    expect(account('A').size).toBe(60);
    expect(readUnsent('A')).toEqual({});
  });
});

describe('a change by a signed-in person', () => {
  beforeEach(async () => {
    auth.userId = 'A';
    account('A').add(Y);
    await open();
  });

  it('is saved', async () => {
    expect(await toggleFavorite(X, false)).toEqual({ favorited: true, result: 'saved' });
    expect(await toggleFavorite(Y, true)).toEqual({ favorited: false, result: 'saved' });
    expect([...account('A')]).toEqual([X]);
    expect(shown()).toEqual([X]);
    expect(readUnsent('A')).toEqual({});
    expect(readFavoriteIds()).toEqual([]); // a copy of the account is not kept on the device
  });

  it.each(['POST', 'offline'])('is kept and reported when the server does not take it (%s), then sent on the next visit', async (kind) => {
    fail.add(kind);
    expect(await toggleFavorite(X, false)).toEqual({ favorited: true, result: 'kept' });
    expect(shown()).toEqual([X, Y]);
    fail.clear();
    await reload();
    expect([...account('A')].sort()).toEqual([X, Y]);
  });

  it('works for a removal too', async () => {
    fail.add('DELETE');
    expect(await removeFavorite(Y)).toEqual({ favorited: false, result: 'kept' });
    expect(shown()).toEqual([]);
    await reload();
    expect(shown()).toEqual([]);
    fail.clear();
    await reload();
    expect([...account('A')]).toEqual([]);
  });

  it('is not hidden, shown to, or sent for anyone else', async () => {
    fail.add('POST');
    await toggleFavorite(X, false);
    await become(null);
    expect(shown()).toEqual([]);
    fail.clear();
    await become('B');
    expect(shown()).toEqual([]);
    expect([...account('B')]).toEqual([]);
    await become('A');
    expect([...account('A')].sort()).toEqual([X, Y]);
  });

  it('keeps the last wish when the heart is tapped twice while the first request is under way', async () => {
    let release = () => {};
    hold = new Promise((resolve) => (release = resolve));
    const first = toggleFavorite(X, false);
    await vi.waitFor(() => expect(readUnsent('A')).toEqual({ [X]: true }));
    const second = toggleFavorite(X, true);
    await vi.waitFor(() => expect(readUnsent('A')).toEqual({ [X]: false }));
    hold = null;
    release();
    await Promise.all([first, second]);
    expect([...account('A')]).toEqual([Y]);
    expect(shown()).toEqual([Y]);
  });

  it('is never sent for person B, whose session replaced the one of person A without a word', async () => {
    fail.add('POST');
    await toggleFavorite(X, false);
    fail.clear();
    let release = () => {};
    hold = new Promise((resolve) => (release = resolve));
    const again = refreshFavorites();
    await vi.waitFor(() => expect(server.mock.calls.at(-1)![1]?.method).toBe('POST'));
    auth.userId = 'B'; // the cookie changes while the request is on its way
    hold = null;
    release();
    await again;
    expect([...account('B')]).toEqual([]);
    expect(readUnsent('A')).toEqual({ [X]: true });
  });

  it('is sent when the connection returns', async () => {
    fail.add('offline');
    await toggleFavorite(X, false);
    fail.clear();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect([...account('A')].sort()).toEqual([X, Y]);
  });

  it('follows a change confirmed in another tab', async () => {
    const key = Object.keys(localStorage);
    account('A').add(Z);
    window.dispatchEvent(new StorageEvent('storage', { key: `shoumanwu_favorites_unsent:A:${Z}`, oldValue: '1', newValue: null }));
    expect(shown()).toEqual([Y, Z]);
    expect(Object.keys(localStorage)).toEqual(key);
  });
});

describe('a session that cannot be renewed', () => {
  it('is not a sign-out: nothing is deleted, handed over or claimed to be an empty list', async () => {
    auth.userId = 'A';
    await open();
    fail.add('POST');
    await toggleFavorite(X, false);
    writeFavoriteIds([Z]);
    auth.error = new Error('503');
    await reload();
    for (const listener of auth.listeners) listener('INITIAL_SESSION', null);
    await settle();
    expect(getFavoritesSnapshot()).toMatchObject({ favoriteIds: [], status: 'error' });
    expect(readUnsent('A')).toEqual({ [X]: true });
    expect(readFavoriteIds()).toEqual([Z]);

    expect(await toggleFavorite(Y, false)).toEqual({ favorited: false, result: 'refused' });
    expect(readFavoriteIds()).toEqual([Z]);

    auth.error = null;
    fail.clear();
    await reload();
    expect([...account('A')].sort()).toEqual([X, Z]);
  });

  it('keeps showing the list of a page that was already open', async () => {
    auth.userId = 'A';
    account('A').add(Y);
    await open();
    auth.error = new Error('503');
    await refreshFavorites();
    expect(getFavoritesSnapshot()).toMatchObject({ favoriteIds: [Y], status: 'ready' });
    fail.add('POST');
    expect(await toggleFavorite(X, false)).toEqual({ favorited: true, result: 'kept' });
    expect(readUnsent('A')).toEqual({ [X]: true });
  });
});

describe('the list', () => {
  it('is an error while the account cannot be read, and recovers', async () => {
    auth.userId = 'A';
    account('A').add(Y);
    fail.add('GET');
    await open();
    expect(getFavoritesSnapshot()).toMatchObject({ status: 'error', userId: 'A', favoriteIds: [] });
    fail.clear();
    await refreshFavorites();
    expect(getFavoritesSnapshot()).toMatchObject({ status: 'ready', favoriteIds: [Y] });
  });

  it('is read once for many hearts, and not at all on pages without any', async () => {
    auth.userId = 'A';
    startFavorites();
    for (let i = 0; i < 5; i += 1) subscribeFavorites(() => {});
    await settle();
    expect(log).toEqual(['GET']);
    log = [];
    await reload(false);
    expect(log).toEqual([]);
    subscribeFavorites(() => {});
    await settle();
    expect(log).toEqual(['GET']);
  });

  it('of person A is gone from the screen the moment they sign out', async () => {
    auth.userId = 'A';
    account('A').add(Y);
    await open();
    for (const listener of auth.listeners) listener('SIGNED_OUT', null);
    expect(getFavoritesSnapshot()).toMatchObject({ favoriteIds: [], isAuthed: false, userId: null });
  });

  it('of person B is not shown as the one of person A when the session changed on the way', async () => {
    account('B').add(Z);
    auth.userId = 'A';
    let release = () => {};
    hold = new Promise((resolve) => (release = resolve));
    subscribeFavorites(() => {});
    await vi.waitFor(() => expect(server).toHaveBeenCalled());
    auth.userId = 'B';
    hold = null;
    release();
    await settle();
    expect(getFavoritesSnapshot()).toMatchObject({ userId: 'A', favoriteIds: [], status: 'error' });
  });

  it('of a visitor without an account stays on the device, without any request', async () => {
    await open();
    expect(await toggleFavorite(X, false)).toEqual({ favorited: true, result: 'saved' });
    expect(readFavoriteIds()).toEqual([X]);
    expect(await removeFavorite(X)).toEqual({ favorited: false, result: 'saved' });
    expect(readFavoriteIds()).toEqual([]);
    expect(server).not.toHaveBeenCalled();
  });
});
