import { act, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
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

// Without exit animations each state replaces the last at once, so no test waits for real frames.
const { exitAnimations } = vi.hoisted(() => ({ exitAnimations: { on: false } }));
vi.mock('motion/react', async (importOriginal) => {
  const motion = await importOriginal<typeof import('motion/react')>();
  return {
    ...motion,
    AnimatePresence: (props: ComponentProps<typeof motion.AnimatePresence>) =>
      exitAnimations.on ? <motion.AnimatePresence {...props} /> : props.children,
  };
});

const mockFetch = vi.mocked(fetchActiveListingsClient);
const copy = getMessages('en').feed;
const realSetTimeout = globalThis.setTimeout;
const realDelay = (ms: number) => new Promise<void>((resolve) => void realSetTimeout(resolve, ms));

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
    expect(container.querySelector('[data-testid="feed-searching"]')).not.toBeNull();
    expect(container.textContent).not.toContain(copy.emptyTitle);
  });

  it('still says there are no listings when the feed really is empty', async () => {
    mockFetch.mockResolvedValue([]);
    const container = await renderFeed();
    expect(container.textContent).toContain(copy.emptyTitle);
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
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
      await advance(1_000);
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(container.textContent).toContain(copy.loadErrorTitle);
      expect(container.textContent).toContain(copy.loadErrorDescription);
      expect(container.querySelector('[data-testid="feed-searching"]')).toBeNull();
      expect(retryButton(container)).not.toBeNull();
    });

    it('keeps the message through background retries, then shows the feed once one works', async () => {
      const container = await renderFeed();
      await advance(15_000);
      let settleLoad = (_: ListingRow[]) => {};
      mockFetch.mockImplementation(() => new Promise((resolve) => (settleLoad = resolve)));
      await advance(20_000);
      expect(mockFetch).toHaveBeenCalledTimes(4);
      expect(container.textContent).toContain(copy.loadErrorTitle);
      await act(async () => settleLoad([listing]));
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
      expect(container.querySelector(`a[href*="${listing.id}"]`)).not.toBeNull();
    });

    it('searches again on retry, and returns to the message if that fails too', async () => {
      const container = await renderFeed();
      await advance(15_000);
      let failLoad = (_: Error) => {};
      mockFetch.mockImplementation(() => new Promise((_, reject) => (failLoad = reject)));
      const calls = mockFetch.mock.calls.length;
      await click(retryButton(container));
      expect(mockFetch).toHaveBeenCalledTimes(calls + 1);
      expect(container.querySelector('[data-testid="feed-searching"]')).not.toBeNull();
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
      await act(async () => failLoad(new Error('Failed to fetch')));
      expect(container.textContent).toContain(copy.loadErrorTitle);
    });

    it('announces the error in a status region that was there before, without the icon name or the button', async () => {
      const container = await renderFeed();
      const region = container.querySelector('[data-testid="feed-status"]')!;
      expect(region.getAttribute('role')).toBe('status');
      expect(region.textContent).toBe('');
      await advance(15_000);
      expect(container.querySelector('[data-testid="feed-status"]')).toBe(region);
      expect(region.textContent).toBe(`${copy.loadErrorTitle}. ${copy.loadErrorDescription}`);
      const icon = Array.from(container.querySelectorAll('span')).find((el) => el.textContent === 'inventory_2');
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
    });

    it('returns the focus to the retry button when the retry fails, but does not steal it', async () => {
      const container = await renderFeed();
      await advance(15_000);
      (retryButton(container) as HTMLElement).focus();
      await click(retryButton(container));
      expect(document.activeElement).toBe(retryButton(container));

      let failLoad = (_: Error) => {};
      mockFetch.mockImplementation(() => new Promise((_, reject) => (failLoad = reject)));
      await click(retryButton(container));
      expect(document.activeElement).toBe(container.querySelector('[data-testid="feed-status"]'));
      (document.activeElement as HTMLElement).blur();
      await act(async () => failLoad(new Error('Failed to fetch')));
      expect(retryButton(container)).not.toBeNull();
      expect(document.activeElement).toBe(document.body);
    });

    it('returns the focus when the retry is refused while the button is still animating out', async () => {
      exitAnimations.on = true;
      onTestFinished(() => void (exitAnimations.on = false));
      const container = await renderFeed();
      await advance(15_000);
      // "Searching" animates out in real frames before the button appears.
      for (let i = 0; i < 100 && !retryButton(container); i += 1) await act(() => realDelay(20));
      const button = retryButton(container) as HTMLElement;
      button.focus();

      let failLoad = (_: Error) => {};
      mockFetch.mockImplementation(() => new Promise((_, reject) => (failLoad = reject)));
      await click(button);
      expect(document.activeElement).toBe(container.querySelector('[data-testid="feed-status"]'));
      await act(async () => failLoad(new Error('Unauthorized')));
      expect(retryButton(container)).toBe(button);
      expect(document.activeElement).toBe(button);
    });

    it('offers the error text to screen readers once, and the button with it', async () => {
      const container = await renderFeed();
      await advance(15_000);
      const readable = container.cloneNode(true) as HTMLElement;
      readable.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
      expect(readable.textContent?.split(copy.loadErrorTitle)).toHaveLength(2);
      expect(readable.textContent?.split(copy.loadErrorDescription)).toHaveLength(2);
      expect(retryButton(readable)).not.toBeNull();
    });

    it('keeps listings that are already on screen', async () => {
      const container = await renderFeed([listing]);
      await advance(75_000);
      expect(mockFetch).toHaveBeenCalledTimes(5);
      expect(container.querySelector(`a[href*="${listing.id}"]`)).not.toBeNull();
      expect(container.textContent).not.toContain(copy.loadErrorTitle);
    });
  });
});
