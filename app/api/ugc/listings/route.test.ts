import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { insertUgcListing } = vi.hoisted(() => ({ insertUgcListing: vi.fn() }));
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: async () => ({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }) }));
vi.mock('@/lib/ugc/insert-listing', () => ({
  insertUgcListing,
  countRecentUgcPosts: async () => 0,
  isUgcRateLimitDbError: () => false,
}));

import { POST } from './route';

const own = (file: string) => `https://project.supabase.co/storage/v1/object/public/ugc-photos/${USER}/${file}`;
const elsewhere = `https://example.org/ugc-photos/${USER}/1.jpg`;

const create = (fields: { photoUrl: string; photoUrls?: string[]; lat?: number; lng?: number }) =>
  POST(
    new Request('http://localhost/api/ugc/listings', {
      method: 'POST',
      body: JSON.stringify({ title: 'Sedia', lat: 45.43, lng: 12.33, postCategory: 'arredamento-casalinghi', ...fields }),
    }),
  );

describe('POST /api/ugc/listings', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co');
    insertUgcListing.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('stores the uploaded photos', async () => {
    const res = await create({ photoUrl: own('1.jpg'), photoUrls: [own('1.jpg'), own('2.jpg')] });
    expect(res.status).toBe(201);
    expect(insertUgcListing.mock.calls[0][0]).toMatchObject({ photoUrl: own('1.jpg'), photoUrls: [own('1.jpg'), own('2.jpg')] });
  });

  it('stores a rounded pickup point only', async () => {
    const res = await create({ photoUrl: own('1.jpg'), lat: 45.4387654, lng: 12.3354321 });
    expect(res.status).toBe(201);
    const [row] = insertUgcListing.mock.calls[0];
    expect(row).toMatchObject({ lat: 45.439, lng: 12.335, city: 'venezia' });
    expect(JSON.stringify(row)).not.toMatch(/45\.4387|12\.3354/);
  });

  it.each([
    ['first photo', { photoUrl: elsewhere }],
    ['gallery', { photoUrl: own('1.jpg'), photoUrls: [own('1.jpg'), elsewhere] }],
  ])('refuses an address outside the own folder as %s', async (_, photos) => {
    expect((await create(photos)).status).toBe(400);
    expect(insertUgcListing).not.toHaveBeenCalled();
  });
});
