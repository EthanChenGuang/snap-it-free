import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, flush, render } from '@/components/test/render';
import { readFavoriteIds, writeFavoriteIds } from './storage';

vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => true }));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'B' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  }),
}));

import { useMergeFavoritesOnLogin } from './merge-on-login';

const Harness = () => (useMergeFavoritesOnLogin(), null);
const mount = async () => {
  await render(createElement(Harness));
  await flush();
};

const request = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
beforeEach(() => {
  localStorage.clear();
  request.mockClear();
  vi.stubGlobal('fetch', request);
});
afterEach(cleanup);

it('does not add the favourites of person A to the account of person B', async () => {
  writeFavoriteIds(['a1'], 'A');
  await mount();
  expect(readFavoriteIds()).toEqual([]);
  expect(request).not.toHaveBeenCalled();
});

it('still adds the ones saved before signing in', async () => {
  writeFavoriteIds(['guest']);
  await mount();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1].body).toBe('{"listingIds":["guest"]}');
});
