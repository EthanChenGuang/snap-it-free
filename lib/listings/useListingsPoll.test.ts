/** @vitest-environment jsdom */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchActiveListingsClient } from './client-queries';
import { useListingsPoll } from './useListingsPoll';
import type { ListingRow } from './types';

vi.mock('./client-queries', () => ({
  fetchActiveListingsClient: vi.fn(),
}));

const mockFetch = vi.mocked(fetchActiveListingsClient);

const initialEmpty: ListingRow[] = [];

const padovaListing: ListingRow = {
  id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  source: 'subito',
  title: 'Scrivania gratis Padova',
  photo_url: 'https://example.com/photo.jpg',
  external_url: 'https://subito.it/annunci/1',
  lat: 45.406,
  lng: 11.877,
  zone: null,
  city: 'padova',
  posted_at: '2026-08-01T10:00:00.000Z',
  expires_at: '2026-08-03T10:00:00.000Z',
  status: 'active',
};

function listing(id: string, postedAt: string): ListingRow {
  return { ...padovaListing, id, posted_at: postedAt };
}

function mountUseListingsPoll(initialListings: ListingRow[]) {
  const hookRef: { current: ReturnType<typeof useListingsPoll> | null } = { current: null };
  let seed = initialListings;

  function Harness() {
    const hook = useListingsPoll(seed);
    hookRef.current = hook;
    return null;
  }

  const container = document.createElement('div');
  const root: Root = createRoot(container);

  act(() => {
    root.render(createElement(Harness));
  });

  return {
    get hook() {
      if (!hookRef.current) {
        throw new Error('useListingsPoll hook not mounted');
      }
      return hookRef.current;
    },
    rerender(nextInitial: ListingRow[]) {
      seed = nextInitial;
      act(() => {
        root.render(createElement(Harness));
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
    },
  };
}

describe('useListingsPoll', () => {
  let mounted: ReturnType<typeof mountUseListingsPoll> | undefined;

  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue([padovaListing]);
  });

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
  });

  it('refresh fetches active listings and updates state', async () => {
    mounted = mountUseListingsPoll(initialEmpty);

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mounted.hook.listings).toContainEqual(padovaListing);
    expect(mounted.hook.totalCount).toBe(1);
    expect(mounted.hook.hasLoaded).toBe(true);
    expect(mounted.hook.isRefreshing).toBe(false);
  });

  it('refresh on mount does not wipe existing listings when fetch returns empty', async () => {
    mockFetch.mockResolvedValue([]);
    mounted = mountUseListingsPoll([padovaListing]);

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mounted.hook.listings).toContainEqual(padovaListing);
  });

  it('does not replace a full client snapshot with a shorter SSR seed', async () => {
    const ssrNewest = listing('ssr-1', '2026-09-06T10:00:00.000Z');
    const fullFeed = [
      listing('a', '2026-09-06T10:00:00.000Z'),
      listing('b', '2026-08-01T10:00:00.000Z'),
      listing('c', '2026-04-01T10:00:00.000Z'),
    ];
    mockFetch.mockResolvedValue(fullFeed);
    mounted = mountUseListingsPoll([ssrNewest]);

    await act(async () => {
      await Promise.resolve();
    });

    expect(mounted.hook.listings).toHaveLength(3);

    mounted.rerender([listing('ssr-2', '2026-09-06T10:05:00.000Z')]);

    expect(mounted.hook.listings).toHaveLength(3);
    expect(mounted.hook.listings.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  describe('timing', () => {
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    const setHidden = (hidden: boolean) => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
      return act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    };
    const goOnline = () =>
      act(async () => {
        window.dispatchEvent(new Event('online'));
      });
    /** Loads that stay in flight until settled by the test. */
    const holdLoads = () => {
      const loads: Array<{ resolve: (rows: ListingRow[]) => void; reject: (error: Error) => void }> = [];
      mockFetch.mockImplementation(() => new Promise((resolve, reject) => loads.push({ resolve, reject })));
      return loads;
    };

    beforeEach(() => {
      vi.useFakeTimers();
      // The middle of the jitter range: delays are exactly 5 s, 10 s, 20 s...
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
    });
    afterEach(() => {
      mounted?.unmount();
      mounted = undefined;
      expect(vi.getTimerCount()).toBe(0);
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('stays "not loaded" after a failure and retries before the next poll', async () => {
      mockFetch.mockRejectedValueOnce(new Error('canceling statement due to statement timeout'));
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(0);
      expect(mounted.hook.hasLoaded).toBe(false);
      expect(mounted.hook.failedLoads).toBe(1);
      expect(mounted.hook.isRefreshing).toBe(false);
      expect(mounted.hook.totalCount).toBeNull();

      await advance(5_000);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mounted.hook.hasLoaded).toBe(true);
      expect(mounted.hook.failedLoads).toBe(0);
      expect(mounted.hook.listings).toEqual([padovaListing]);

      await advance(60_000);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('backs off between retries while the database keeps failing', async () => {
      mockFetch.mockRejectedValue(new Error('timeout'));
      mounted = mountUseListingsPoll([padovaListing]);
      for (const [wait, calls] of [[0, 1], [5_000, 2], [5_000, 2], [5_000, 3], [15_000, 3], [5_000, 4]]) {
        await advance(wait);
        expect(mockFetch).toHaveBeenCalledTimes(calls);
      }
      expect(mounted.hook.listings).toEqual([padovaListing]);
    });

    it('caps the back-off at the poll interval, and never adds polls on top', async () => {
      mockFetch.mockRejectedValue(new Error('timeout'));
      mounted = mountUseListingsPoll(initialEmpty);
      // 5 + 10 + 20 + 40 + 80 + 160 s, then every 300 s.
      await advance(315_000);
      expect(mockFetch).toHaveBeenCalledTimes(7);
      for (let i = 1; i <= 5; i += 1) {
        await advance(299_999);
        expect(mockFetch).toHaveBeenCalledTimes(6 + i);
        await advance(1);
        expect(mockFetch).toHaveBeenCalledTimes(7 + i);
      }
    });

    it.each([[0, 3_750], [1, 6_250]])('jitters the retry delay (random %d waits %d ms)', async (random, delay) => {
      vi.mocked(Math.random).mockReturnValue(random);
      mockFetch.mockRejectedValue(new Error('timeout'));
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(delay - 1);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('never runs two loads at once: poll, events and the retry button join the one in flight', async () => {
      const loads = holdLoads();
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(700_000);
      await goOnline();
      await setHidden(false);
      let joined = 0;
      void mounted.hook.refresh().then(() => (joined += 1));
      void mounted.hook.refresh().then(() => (joined += 1));
      expect(mockFetch).toHaveBeenCalledTimes(1);

      await act(async () => loads[0].reject(new Error('timeout')));
      expect(joined).toBe(2);
      await advance(5_000);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('retries at once from the button, without a second retry from the pending timer', async () => {
      mockFetch.mockRejectedValue(new Error('timeout'));
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(1_000);
      await act(() => mounted!.hook.refresh());
      expect(mockFetch).toHaveBeenCalledTimes(2);
      // The button does not lengthen the back-off: the next automatic retry is still 5 s away.
      await advance(4_999);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      await advance(1);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('retries as soon as the phone is back online, but at most every 5 s', async () => {
      mockFetch.mockRejectedValue(new Error('offline'));
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(35_000); // 4 loads so far, the next one in 40 s
      expect(mockFetch).toHaveBeenCalledTimes(4);
      await advance(1_000);
      for (let i = 0; i < 10; i += 1) await goOnline();
      expect(mockFetch).toHaveBeenCalledTimes(4);
      await advance(4_000);
      expect(mockFetch).toHaveBeenCalledTimes(5);
      await advance(20_000);
      await goOnline();
      await advance(0);
      expect(mockFetch).toHaveBeenCalledTimes(6);
    });

    it('does not reload a loaded feed because of an online or focus event', async () => {
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(60_000);
      await goOnline();
      await setHidden(false);
      await advance(1_000);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('waits while the page is hidden and catches up once it is visible', async () => {
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(0);
      await setHidden(true);
      await advance(1_200_000);
      await goOnline();
      expect(mockFetch).toHaveBeenCalledTimes(1);
      await setHidden(false);
      await advance(0);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      await advance(300_000);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('keeps the listings and the poll rhythm when a later load fails', async () => {
      mounted = mountUseListingsPoll(initialEmpty);
      await advance(0);
      mockFetch.mockRejectedValue(new Error('timeout'));
      await advance(300_000);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      await advance(299_999);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mounted.hook.listings).toEqual([padovaListing]);
      expect(mounted.hook.hasLoaded).toBe(true);
    });

    it('cancels the load in flight and starts nothing more after unmount', async () => {
      holdLoads();
      mounted = mountUseListingsPoll(initialEmpty);
      const signal = mockFetch.mock.calls[0][0];
      expect(signal?.aborted).toBe(false);
      mounted.unmount();
      expect(signal?.aborted).toBe(true);
      await goOnline();
      await advance(1_000_000);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });
});
