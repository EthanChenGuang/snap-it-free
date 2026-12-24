import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ user: { id: '' } as { id: string } | null, upsert: vi.fn(), remove: vi.fn(), lookup: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: async () => db.user }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({
      upsert: db.upsert,
      select: () => ({ eq: async () => ({ data: [{ listing_id: 'x' }], error: null }) }),
      delete: () => ({ eq: () => ({ eq: db.remove }) }),
    }),
  }),
}));

vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({ from: () => ({ select: () => ({ in: db.lookup }) }) }) }));

import { DELETE, GET } from '@/app/api/favorites/route';
import { POST } from '@/app/api/favorites/merge/route';

const id = (n: number) => `550e8400-e29b-41d4-a716-${String(n).padStart(12, '0')}`;
const [ME, OTHER, X, Y, GONE] = [id(1), id(2), id(3), id(4), id(9)];
const merge = (body: unknown) => POST(new Request('https://x.test/api/favorites/merge', { method: 'POST', body: JSON.stringify(body) }));
const remove = (query: string) => DELETE(new Request(`https://x.test/api/favorites?${query}`, { method: 'DELETE' }));

beforeEach(() => {
  db.user = { id: ME };
  db.remove.mockReset().mockResolvedValue({ error: null });
  db.lookup.mockReset().mockImplementation(async (_: string, ids: string[]) => ({ data: ids.filter((one) => one !== GONE).map((one) => ({ id: one })), error: null }));
  db.upsert.mockReset().mockImplementation(async (rows: { listing_id: string }[]) => ({
    error: rows.some((row) => row.listing_id === GONE) ? { code: '23503', message: 'foreign key' } : null,
  }));
});

describe('favourites belong to the person the browser thinks is signed in', () => {
  it('refuses to add or remove for someone else', async () => {
    expect((await merge({ owner: OTHER, listingIds: [X] })).status).toBe(409);
    expect((await remove(`listingId=${X}&owner=${OTHER}`)).status).toBe(409);
    expect(db.upsert).not.toHaveBeenCalled();
    expect(db.remove).not.toHaveBeenCalled();
  });

  it('accepts the right owner, and pages opened before this release, which send none', async () => {
    for (const owner of [{ owner: ME }, {}]) expect((await merge({ ...owner, listingIds: [X] })).status).toBe(200);
    for (const owner of [`&owner=${ME}`, '']) expect((await remove(`listingId=${X}${owner}`)).status).toBe(200);
    expect(db.upsert.mock.calls[0][0]).toEqual([{ user_id: ME, listing_id: X }]);
  });

  it('says whose list it returns', async () => {
    expect(await (await GET()).json()).toEqual({ userId: ME, listingIds: ['x'] });
  });
});

describe('a listing that no longer exists', () => {
  it('does not keep the others out, at three database calls however long the list is', async () => {
    const many = Array.from({ length: 99 }, (_, n) => id(100 + n));
    const res = await merge({ owner: ME, listingIds: [...many.slice(0, 50), GONE, ...many.slice(50)] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, merged: 99, gone: [GONE] });
    expect(db.upsert.mock.calls.at(-1)![0].map((row: { listing_id: string }) => row.listing_id)).toEqual(many);
    expect(db.upsert.mock.calls.length + db.lookup.mock.calls.length).toBe(3);
  });

  it('costs nothing when all exist, and saves nothing when none does', async () => {
    expect(await (await merge({ owner: ME, listingIds: [X, Y] })).json()).toEqual({ ok: true, merged: 2, gone: [] });
    expect(db.lookup).not.toHaveBeenCalled();
    db.upsert.mockClear();
    expect(await (await merge({ owner: ME, listingIds: [GONE] })).json()).toEqual({ ok: true, merged: 0, gone: [GONE] });
    expect(db.upsert).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['the first save fails for another reason', () => db.upsert.mockResolvedValue({ error: { code: 'XX000', message: 'boom' } })],
    ['the lookup fails', () => db.lookup.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } })],
    ['the second save fails', () => db.upsert.mockResolvedValue({ error: { code: '23503', message: 'fk' } })],
  ])('is no success, and names nothing as gone, when %s', async (_name, arrange) => {
    arrange();
    const res = await merge({ owner: ME, listingIds: [X, GONE] });
    expect(res.status).toBe(500);
    expect(await res.json()).not.toHaveProperty('gone');
  });
});

it('accepts every id the database can hold, as the browser does', async () => {
  expect((await merge({ owner: ME, listingIds: ['11111111-1111-1111-1111-111111111111'] })).status).toBe(200);
  expect((await merge({ owner: ME, listingIds: ['not-an-id'] })).status).toBe(400);
});
