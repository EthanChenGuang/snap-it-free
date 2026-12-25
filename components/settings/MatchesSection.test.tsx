import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsNavBadge } from '@/components/shell/UnreadMatchBadge';
import { cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { MatchesSection } from './MatchesSection';

let user: { id: string } | null;
vi.mock('@/lib/auth/useAuthSession', () => ({ useAuthSession: () => ({ user, email: null, loading: false }) }));
vi.mock('@/lib/messages/useUnreadMessageCount', () => ({ useUnreadMessageCount: () => ({ count: 0 }) }));

const match = (listingId: string, over: object = {}) => ({
  listingId, title: 'Divano', title_en: 'Sofa', title_zh: '沙发', zone: null, city: 'padova',
  keyword: 'divano', alertZone: null, alertCity: 'padova', createdAt: '2026-12-25T00:00:00Z', ...over,
});
let unread: ReturnType<typeof match>[];
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith('/unread-count')) return jsonResponse(200, { count: unread.length });
  if (url.endsWith('/read')) {
    unread = unread.filter((item) => !url.includes(item.listingId));
    return jsonResponse(200, { ok: true });
  }
  return jsonResponse(200, { matches: unread });
});

beforeEach(() => {
  user = { id: 'user-1' };
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('MatchesSection', () => {
  it('is absent for a visitor, without a request, and for a person without matches', async () => {
    unread = [];
    expect((await render(<MatchesSection />)).innerHTML).toBe('');
    user = null;
    fetchMock.mockClear();
    expect((await render(<MatchesSection />)).innerHTML).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the title in the language of the person, the city, and what they asked for', async () => {
    unread = [match('a'), match('b', { zone: 'mestre_marghera', alertCity: null, keyword: null, alertZone: 'mestre_marghera' })];
    const container = await render(<MatchesSection />, 'zh');
    await flush();
    const items = [...container.querySelectorAll('li')].map((item) => [...item.querySelectorAll('p')].map((p) => p.textContent));
    expect(items[0]).toEqual(['沙发', '帕多瓦 · divano']);
    expect(items[1][0]).toBe('沙发');
  });

  it('takes an opened match off the badge at once and marks it read', async () => {
    unread = [match('a'), match('b')];
    let answer = () => {};
    const container = await render(<><MatchesSection /><SettingsNavBadge /></>);
    await flush();
    const badge = () => container.querySelector('span[aria-label]')?.textContent;
    expect(badge()).toBe('2');

    const held = new Promise<void>((resolve) => (answer = resolve));
    fetchMock.mockImplementationOnce(async () => {
      await held;
      unread = unread.slice(1);
      return jsonResponse(200, { ok: true });
    });
    const link = container.querySelector('a[href="/listing/a"]');
    link?.addEventListener('click', (event) => event.preventDefault());
    await click(link);
    expect(badge()).toBe('1');
    await act(async () => answer());
    await flush();
    expect(badge()).toBe('1');
    expect(fetchMock).toHaveBeenCalledWith('/api/alerts/matches/a/read', expect.objectContaining({ method: 'POST' }));
  });

  it('scrolls to itself when a push opened #matches', async () => {
    unread = [match('a')];
    window.location.hash = '#matches';
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await render(<MatchesSection />);
    await flush();
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});
