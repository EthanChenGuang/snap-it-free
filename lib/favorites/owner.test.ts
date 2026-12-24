import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAVORITES_CHANGE_EVENT, claimFavoriteIds, readFavoriteIds, writeFavoriteIds } from './storage';

const session = vi.hoisted(() => ({ userId: null as string | null, listeners: [] as ((event: string, s: unknown) => void)[] }));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => true }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: session.userId ? { user: { id: session.userId } } : null } }),
      onAuthStateChange: (listener: (event: string, s: unknown) => void) => {
        session.listeners.push(listener);
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  }),
}));

import { __resetFavoritesStoreForTests, getFavoritesSnapshot, subscribeFavorites } from './store';

const become = (userId: string | null, event = userId ? 'SIGNED_IN' : 'SIGNED_OUT') => {
  session.userId = userId;
  for (const listener of session.listeners) listener(event, userId ? { user: { id: userId } } : null);
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  localStorage.clear();
  session.userId = null;
  session.listeners = [];
  __resetFavoritesStoreForTests();
});

describe('claimFavoriteIds', () => {
  it('keeps ids saved without an account, whoever comes next', () => {
    writeFavoriteIds(['guest']);
    claimFavoriteIds('A');
    expect(readFavoriteIds()).toEqual(['guest']);
  });

  it.each(['B', null])('drops the ids of person A for %s', (next) => {
    writeFavoriteIds(['a1'], 'A');
    const changed = vi.fn();
    window.addEventListener(FAVORITES_CHANGE_EVENT, changed);
    claimFavoriteIds('A');
    expect(readFavoriteIds()).toEqual(['a1']);
    expect(changed).not.toHaveBeenCalled();
    claimFavoriteIds(next);
    expect(readFavoriteIds()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
    window.removeEventListener(FAVORITES_CHANGE_EVENT, changed);
    writeFavoriteIds(['new']);
    claimFavoriteIds('C');
    expect(readFavoriteIds()).toEqual(['new']);
  });
});

describe('the favourites of the person before', () => {
  const online = () =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ listingIds: [`of-${session.userId}`] }))));
  const offline = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));

  async function personA() {
    online();
    session.userId = 'A';
    subscribeFavorites(() => {});
    await settle();
    expect(readFavoriteIds()).toEqual(['of-A']);
  }

  it('are gone after signing out', async () => {
    await personA();
    become(null);
    await settle();
    expect(readFavoriteIds()).toEqual([]);
    expect(getFavoritesSnapshot().favoriteIds).toEqual([]);
  });

  it('are not shown to person B, who signs in without A signing out and is offline', async () => {
    await personA();
    offline();
    become('B');
    await settle();
    expect(getFavoritesSnapshot().favoriteIds).toEqual([]);
    expect(readFavoriteIds()).toEqual([]);
  });

  it('are not shown to person B on a fresh page either', async () => {
    await personA();
    __resetFavoritesStoreForTests();
    session.listeners = [];
    session.userId = 'B';
    offline();
    subscribeFavorites(() => {});
    await settle();
    expect(getFavoritesSnapshot().favoriteIds).toEqual([]);
  });

  it('stay for person A when offline', async () => {
    await personA();
    __resetFavoritesStoreForTests();
    session.listeners = [];
    offline();
    subscribeFavorites(() => {});
    await settle();
    expect(getFavoritesSnapshot().favoriteIds).toEqual(['of-A']);
  });
});
