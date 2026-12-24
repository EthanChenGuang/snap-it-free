import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, cleanup, click, flush, render } from '@/components/test/render';
import { FeedFilterProvider } from '@/components/shell/FeedFilterContext';
import { FeedScrollProvider } from '@/components/shell/FeedScrollContext';
import { fetchActiveListingsClient } from '@/lib/listings/client-queries';
import type { ListingRow } from '@/lib/listings/types';
import { getMessages } from '@/messages';
import { FeedHomeClient } from './FeedHomeClient';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/listings/client-queries', () => ({ fetchActiveListingsClient: vi.fn() }));

const mockFetch = vi.mocked(fetchActiveListingsClient);
const copy = getMessages('en').feed;

const renderFeed = async (initialListings: ListingRow[] = []) => {
  const container = await render(
    <FeedFilterProvider>
      <FeedScrollProvider>
        <FeedHomeClient initialListings={initialListings} initialTotalCount={null} />
      </FeedScrollProvider>
    </FeedFilterProvider>,
  );
  await flush();
  return container;
};

describe('home feed when the database read fails', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });
  afterEach(cleanup);

  it('keeps searching instead of claiming there are no listings', async () => {
    mockFetch.mockRejectedValue(new Error('canceling statement due to statement timeout'));
    const container = await renderFeed();
    expect(mockFetch).toHaveBeenCalled();
    // The skeleton stays mounted during its exit animation, so look only after that would have ended.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 800));
    });
    expect(container.querySelector('[data-testid="feed-searching"]')).not.toBeNull();
    expect(container.textContent).not.toContain(copy.emptyTitle);
  });

  it('still says there are no listings when the feed really is empty', async () => {
    mockFetch.mockResolvedValue([]);
    const container = await renderFeed();
    await vi.waitFor(() => expect(container.textContent).toContain(copy.emptyTitle));
  });

  describe('and keeps failing (loads start after 0, 5, 15, 35 and 75 s)', () => {
    const listing: ListingRow = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      source: 'subito',
      title: 'Scrivania gratis',
      photo_url: 'https://example.com/photo.jpg',
      external_url: 'https://subito.it/annunci/1',
      lat: 45.4,
      lng: 11.8,
      zone: null,
      city: 'padova',
      posted_at: '2026-08-01T10:00:00.000Z',
      expires_at: '2027-08-03T10:00:00.000Z',
      status: 'active',
    };
    const retryButton = (container: HTMLElement) => byText(container, 'button', copy.retry);
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    /** Exit animations run on real frames, so give them real time. */
    const realSetTimeout = globalThis.setTimeout;
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => realSetTimeout(resolve, 800));
      });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      mockFetch.mockRejectedValue(new Error('Failed to fetch'));
    });
    afterEach(async () => {
      await cleanup();
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('says so after three failures, not before, and offers a retry', async () => {
      const container = await renderFeed();
      await advance(14_000);
      await settle();
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
      await advance(1_000);
      await settle();
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(container.textContent).toContain(copy.loadErrorTitle);
      expect(container.textContent).toContain(copy.loadErrorDescription);
      expect(container.querySelector('[data-testid="feed-searching"]')).toBeNull();
      expect(retryButton(container)).not.toBeNull();
    });

    it('keeps the message through background retries, then shows the feed once one works', async () => {
      const container = await renderFeed();
      await advance(15_000);
      await settle();
      let settleLoad = (_: ListingRow[]) => {};
      mockFetch.mockImplementation(() => new Promise((resolve) => (settleLoad = resolve)));
      await advance(20_000);
      expect(mockFetch).toHaveBeenCalledTimes(4);
      expect(container.textContent).toContain(copy.loadErrorTitle);
      await act(async () => settleLoad([listing]));
      await settle();
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
      expect(container.querySelector(`a[href*="${listing.id}"]`)).not.toBeNull();
    });

    it('searches again on retry, and returns to the message if that fails too', async () => {
      const container = await renderFeed();
      await advance(15_000);
      await settle();
      let failLoad = (_: Error) => {};
      mockFetch.mockImplementation(() => new Promise((_, reject) => (failLoad = reject)));
      const calls = mockFetch.mock.calls.length;
      await click(retryButton(container));
      await settle();
      expect(mockFetch).toHaveBeenCalledTimes(calls + 1);
      expect(container.querySelector('[data-testid="feed-searching"]')).not.toBeNull();
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
      await act(async () => failLoad(new Error('Failed to fetch')));
      await settle();
      expect(container.textContent).toContain(copy.loadErrorTitle);
    });

    it('keeps listings that are already on screen', async () => {
      const container = await renderFeed([listing]);
      await advance(75_000);
      await settle();
      expect(mockFetch).toHaveBeenCalledTimes(5);
      expect(container.querySelector(`a[href*="${listing.id}"]`)).not.toBeNull();
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
    });
  });
});
