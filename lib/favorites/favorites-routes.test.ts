import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ user: { id: '' } as { id: string } | null, upsert: vi.fn(), remove: vi.fn() }));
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

import { DELETE, GET } from '@/app/api/favorites/route';
import { POST } from '@/app/api/favorites/merge/route';

const id = (n: number) => `550e8400-e29b-41d4-a716-${String(n).padStart(12, '0')}`;
const [ME, OTHER, X, Y, GONE] = [id(1), id(2), id(3), id(4), id(9)];
const merge = (body: unknown) => POST(new Request('https://x.test/api/favorites/merge', { method: 'POST', body: JSON.stringify(body) }));
const remove = (query: string) => DELETE(new Request(`https://x.test/api/favorites?${query}`, { method: 'DELETE' }));

beforeEach(() => {
  db.user = { id: ME };
  db.remove.mockReset().mockResolvedValue({ error: null });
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
  it('does not keep the others out', async () => {
    const res = await merge({ owner: ME, listingIds: [X, GONE, Y] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, merged: 2 });
    expect(db.upsert.mock.calls.slice(1).map(([rows]) => rows[0].listing_id)).toEqual([X, GONE, Y]);
  });

  it('is an error when the database refuses for another reason', async () => {
    db.upsert.mockResolvedValue({ error: { code: 'XX000', message: 'boom' } });
    expect((await merge({ owner: ME, listingIds: [X] })).status).toBe(500);
    db.upsert.mockReset().mockResolvedValueOnce({ error: { code: '23503', message: 'fk' } }).mockResolvedValue({ error: { code: 'XX000', message: 'boom' } });
    expect((await merge({ owner: ME, listingIds: [X, Y] })).status).toBe(500);
  });
});
