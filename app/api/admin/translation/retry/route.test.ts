import { beforeEach, describe, expect, it, vi } from 'vitest';

const { translateListingFields, tables } = vi.hoisted(() => ({
  translateListingFields: vi.fn(),
  tables: { listings: [] as Array<Record<string, unknown>>, queue: [] as string[], writes: [] as string[] },
}));

vi.mock('@/lib/admin/operator-route', () => ({ requireOperatorSession: async () => ({ user: {} }) }));
vi.mock('@/lib/admin/translate', () => ({ translateListingFields }));
vi.mock('@/lib/admin/translation-usage-log', () => ({ recordTranslationSuccess: vi.fn() }));
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    from: (table: string) => ({
      // Like the API, returns only the columns that were asked for.
      select: (columns: string) => ({
        eq: (_: string, id: string) => ({
          maybeSingle: async () => {
            const row = table === 'listings' ? tables.listings.find((listing) => listing.id === id) : null;
            const picked = row && Object.fromEntries(columns.split(', ').map((column) => [column, row[column]]));
            return { data: picked ?? null, error: null };
          },
        }),
        in: async () => ({ data: tables.queue.map((listing_id) => ({ listing_id })), error: null }),
      }),
      update: () => ({ eq: async (_: string, id: string) => (tables.writes.push(`${table} update ${id}`), { error: null }) }),
      upsert: async (row: { listing_id: string }) => (tables.writes.push(`${table} upsert ${row.listing_id}`), { error: null }),
      delete: () => ({ eq: async (_: string, id: string) => (tables.writes.push(`${table} delete ${id}`), { error: null }) }),
    }),
  }),
}));

import { POST } from './route';

const USER_POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCRAPED = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const retry = async (body: unknown) => {
  const res = await POST(
    new Request('http://localhost/api/admin/translation/retry', { method: 'POST', body: JSON.stringify(body) }),
  );
  return { status: res.status, body: await res.json() };
};

describe('POST /api/admin/translation/retry', () => {
  beforeEach(() => {
    const listing = { category: null, raw_payload: null };
    tables.listings = [
      { ...listing, id: USER_POST, source: 'ugc', title: 'Divano di Anna' },
      { ...listing, id: SCRAPED, source: 'subito', title: 'Lampada' },
    ];
    tables.queue = [USER_POST, SCRAPED];
    tables.writes = [];
    translateListingFields
      .mockReset()
      .mockResolvedValue({ ok: true, provider: 'gemini', durationMs: 1, translations: {}, usage: {} });
  });

  it.each([
    ['by id', { listing_ids: [USER_POST, SCRAPED] }],
    ['with all pending', { all_pending: true }],
  ])('translates scraped listings but refuses user posts, %s', async (_, body) => {
    const res = await retry(body);
    expect(res.status).toBe(200);
    expect(translateListingFields).toHaveBeenCalledTimes(1);
    expect(translateListingFields.mock.calls[0][0].title).toBe('Lampada');
    expect(res.body.processed.map((item: { listingId: string }) => item.listingId)).toEqual([SCRAPED]);
    expect(res.body.failures).toEqual([{ listingId: USER_POST, error: 'Listings posted by users are not translated' }]);
    expect(tables.writes.filter((write) => write.includes(USER_POST))).toEqual([]);
  });
});
