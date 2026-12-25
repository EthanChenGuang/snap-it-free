import { beforeEach, describe, expect, it, vi } from 'vitest';

let rows: unknown[] = [];
const select = vi.fn();
const builder: Record<string, unknown> = {
  then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null, status: 200 }).then(resolve),
};
for (const name of ['eq', 'is', 'order', 'limit']) builder[name] = () => builder;
builder.select = (columns: string) => (select(columns), builder);

vi.mock('@/lib/supabase/auth', () => ({ requireAuth: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: () => builder }) }));

const listing = { title: 'Divano', title_en: 'Sofa', title_zh: '沙发', zone: null, city: 'padova', lat: null, lng: null };
const row = (listing_id: string, alert: object) => ({ listing_id, created_at: '2026-12-25T00:00:00Z', alerts: alert, listings: listing });

beforeEach(() => select.mockClear());

describe('GET /api/alerts/matches', () => {
  it('returns the city of the alert and never the encoded keyword', async () => {
    rows = [row('a', { keyword: '@city:padova@divano', zone: null }), row('b', { keyword: '@city:padova@', zone: null })];
    const body = await (await import('./route')).GET().then((response) => response.json());
    expect(body.matches).toMatchObject([
      { listingId: 'a', keyword: 'divano', alertCity: 'padova', city: 'padova', title_zh: '沙发' },
      { listingId: 'b', keyword: null, alertCity: 'padova' },
    ]);
    expect(JSON.stringify(body)).not.toContain('@city');
  });

  it('lists a listing once when two alerts found it', async () => {
    rows = [row('a', { keyword: 'div', zone: null }), row('a', { keyword: 'divano', zone: null }), row('b', { keyword: 'div', zone: null })];
    const body = await (await import('./route')).GET().then((response) => response.json());
    expect(body.matches.map((match: { listingId: string }) => match.listingId)).toEqual(['a', 'b']);
  });
});

describe('GET /api/alerts/matches/unread-count', () => {
  it('counts listings, not alerts, and like the list only those the person can open', async () => {
    rows = [{ listing_id: 'a' }, { listing_id: 'a' }, { listing_id: 'b' }];
    const body = await (await import('./unread-count/route')).GET().then((response) => response.json());
    expect(body).toEqual({ count: 2 });
    rows = [];
    await (await import('./route')).GET();
    for (const [columns] of select.mock.calls) expect(columns).toContain('listings!inner');
  });
});
