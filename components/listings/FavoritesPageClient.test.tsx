import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, cleanup, click, flush, render } from '@/components/test/render';
import { addUnsent, readFavoriteIds, writeFavoriteIds } from '@/lib/favorites/storage';
import { __resetFavoritesStoreForTests, removeFavorite, subscribeFavorites } from '@/lib/favorites/store';
import { getMessages } from '@/messages';

const mocks = vi.hoisted(() => ({
  userId: null as string | null,
  listeners: [] as ((event: string, s: unknown) => void)[],
  listings: vi.fn(),
  sessionError: null as Error | null,
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: mocks.userId ? { user: { id: mocks.userId } } : null }, error: mocks.sessionError }),
      onAuthStateChange: (listener: (event: string, s: unknown) => void) => {
        mocks.listeners.push(listener);
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  }),
}));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => true }));
vi.mock('@/lib/listings/client-queries', () => ({ fetchListingsByIdsClient: mocks.listings }));
vi.mock('@/components/listings/ListListingCard', () => ({ ListListingCard: ({ listing }: { listing: { id: string } }) => <p>card {listing.id}</p> }));
vi.mock('@/components/ugc/AuthPromptModal', () => ({ AuthPromptModal: () => null }));
import { FavoritesPageClient } from './FavoritesPageClient';

const copy = getMessages('en').favorites;
/** The store takes its turn behind a lock and a queue, so a few microtasks are not enough. */
const settle = async () => {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  await flush();
};
const text = () => document.body.textContent ?? '';
const mount = async () => {
  await render(<FavoritesPageClient />);
  await settle();
};
const signal = async (event: string) => {
  await act(async () => void window.dispatchEvent(new Event(event)));
  await settle();
};
const signIn = async (id: string) => {
  mocks.userId = id;
  await act(async () => mocks.listeners.forEach((listener) => listener('SIGNED_IN', { user: { id } })));
  await settle();
};
const request = vi.fn();
const answer = (...listingIds: string[]) => request.mockImplementation(async () => new Response(JSON.stringify({ listingIds })));
const offline = () => request.mockImplementation(async () => { throw new TypeError('offline'); });

beforeEach(() => {
  localStorage.clear();
  mocks.userId = 'B';
  mocks.sessionError = null;
  __resetFavoritesStoreForTests();
  mocks.listeners = [];
  mocks.listings.mockReset().mockImplementation(async (ids: string[]) => ids.map((id) => ({ id })));
  request.mockReset();
  vi.stubGlobal('fetch', request);
});
afterEach(cleanup);

describe('FavoritesPageClient', () => {
  it('shows the saved listings', async () => {
    answer('b1');
    await mount();
    expect(text()).toContain('card b1');
  });

  it.each([
    ['fails', offline],
    ['is refused', () => request.mockImplementation(async () => new Response('{}', { status: 401 }))],
    ['breaks', () => request.mockImplementation(async () => new Response('<html>', { status: 200 }))],
  ])('shows an error with a retry button when the request %s, never the ids on the device', async (_name, arrange) => {
    writeFavoriteIds(['a1']);
    arrange();
    await mount();
    expect(text()).toBe(copy.loadError + copy.retry);
    expect(mocks.listings).not.toHaveBeenCalled();

    answer('b1');
    await click(byText(document.body, 'button', copy.retry));
    await settle();
    expect(text()).toContain('card b1');
    expect(text()).not.toContain(copy.loadError);
  });

  it('reads the list again when it is opened from a page that already had one, once', async () => {
    answer('b1');
    await mount();
    expect(request).toHaveBeenCalledTimes(1);
    await cleanup();
    answer('b1', 'b2'); // saved on another device meanwhile
    request.mockClear();
    await mount();
    expect(text()).toContain('card b2');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not read the list twice when it is already being read', async () => {
    let release: (r: Response) => void = () => {};
    request.mockImplementation(() => new Promise((resolve) => (release = resolve)));
    subscribeFavorites(() => {});
    await settle();
    await mount();
    await act(async () => release(new Response('{"listingIds":["b1"]}')));
    await settle();
    expect(text()).toContain('card b1');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('gives both requests a time limit', async () => {
    answer('b1');
    await mount();
    expect(request.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(mocks.listings.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
  });

  it('retries by itself when the connection returns', async () => {
    offline();
    await mount();
    expect(text()).toContain(copy.loadError);
    answer('b1');
    await signal('online');
    expect(text()).toContain('card b1');
  });

  it.each(['B', null])('shows the error, not "no favourites", when the listings cannot be loaded (user %s)', async (userId) => {
    mocks.userId = userId;
    writeFavoriteIds(['x1']);
    answer('x1');
    mocks.listings.mockRejectedValue(new Error('offline'));
    await mount();
    expect(text()).toBe(copy.loadError + copy.retry);
  });

  it('shows the error when an expired session cannot be renewed, and keeps what is on the device', async () => {
    writeFavoriteIds(['b1']);
    mocks.userId = null;
    mocks.sessionError = new Error('offline');
    await mount();
    await act(async () => mocks.listeners.forEach((listener) => listener('INITIAL_SESSION', null)));
    await settle();
    expect(text()).toBe(copy.loadError + copy.retry);
    expect(readFavoriteIds()).toEqual(['b1']);
  });

  it('removes a card without a request when its heart is tapped, also if the server refuses', async () => {
    const [one, two] = ['550e8400-e29b-41d4-a716-446655440001', '550e8400-e29b-41d4-a716-446655440002'];
    answer(one, two);
    await mount();
    expect(text()).toContain(`card ${two}`);
    mocks.listings.mockClear();
    offline();
    await act(async () => void (await removeFavorite(one)));
    await settle();
    expect(text()).not.toContain(`card ${one}`);
    expect(text()).toContain(`card ${two}`);
    expect(mocks.listings).not.toHaveBeenCalled();
  });

  it('keeps the list of the same person when a later reload fails', async () => {
    answer('b1');
    await mount();
    offline();
    await signal('online');
    expect(text()).toContain('card b1');
  });

  it('replaces the list of person A at once when person B signs in, and shows the error if the request fails', async () => {
    answer('a1');
    mocks.userId = 'A';
    await mount();
    expect(text()).toContain('card a1');
    let fail: (e: Error) => void = () => {};
    request.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    await signIn('B');
    expect(text()).toBe(getMessages('en').list.refreshing);
    await act(async () => fail(new TypeError('offline')));
    await settle();
    expect(text()).toBe(copy.loadError + copy.retry);
  });

  it('shows a visitor who signed out nothing of the person before', async () => {
    mocks.userId = null;
    addUnsent('A', 'a1', true);
    await mount();
    expect(text()).toContain(copy.emptyTitle);
    expect(mocks.listings).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('ignores an answer for person A that arrives after person B', async () => {
    let release: (r: Response) => void = () => {};
    mocks.userId = 'A';
    request.mockImplementation((_url: string, init: RequestInit) => new Promise((resolve, reject) => {
      release = resolve;
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    await mount();
    answer('b1');
    await signIn('B');
    expect(text()).toContain('card b1');
    await act(async () => release(new Response('{"listingIds":["a1"]}')));
    await settle();
    expect(text()).toContain('card b1');
    expect(text()).not.toContain('card a1');
  });
});
