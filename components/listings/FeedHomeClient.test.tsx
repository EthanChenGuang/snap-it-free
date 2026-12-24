import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, flush, render } from '@/components/test/render';
import { FeedFilterProvider } from '@/components/shell/FeedFilterContext';
import { FeedScrollProvider } from '@/components/shell/FeedScrollContext';
import { fetchActiveListingsClient } from '@/lib/listings/client-queries';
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

const renderFeed = async () => {
  const container = await render(
    <FeedFilterProvider>
      <FeedScrollProvider>
        <FeedHomeClient initialListings={[]} initialTotalCount={null} />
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
});
