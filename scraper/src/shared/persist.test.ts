import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { persistBatch, persistListing } from './persist.js';
import type { RawListing } from '../subito/extract.js';
import type { CanonicalListing } from './schema.js';

vi.mock('../translate/ingest.js', () => ({
  translateBatch: vi.fn().mockResolvedValue(undefined),
}));

const baseListing: CanonicalListing = {
  source: 'subito',
  external_id: '655558887',
  title: 'regalo lampada',
  photo_url: 'https://images.sbito.it/test/lamp.jpg',
  external_url: 'https://www.subito.it/annuncio/lamp-655558887.htm',
  lat: 45.434,
  lng: 12.338,
  zone: null,
  city: 'padova',
  region: 'veneto',
  category: 'informatica',
  status: 'active',
  posted_at: new Date('2026-07-25T10:00:00Z'),
  expires_at: new Date('2026-07-27T10:00:00Z'),
  content_hash: 'a'.repeat(64),
};

function createMockSupabase(options: {
  existingHash?: string | null;
  existingCrawlHash?: string | null;
  existingId?: string;
  upsertError?: Error | null;
  touchError?: Error | null;
}) {
  const upsertedId = options.existingId ?? 'listing-uuid-1';
  const single = vi.fn().mockResolvedValue({
    data: { id: upsertedId },
    error: options.upsertError ?? null,
  });
  const selectAfterUpsert = vi.fn().mockReturnValue({ single });
  const upsert = vi.fn().mockReturnValue({ select: selectAfterUpsert });
  const touchEq = vi.fn().mockResolvedValue({ error: options.touchError ?? null });
  const touchUpdate = vi.fn().mockReturnValue({ eq: touchEq });
  const maybeSingle = vi.fn().mockResolvedValue({
    data:
      options.existingHash != null
        ? {
            id: upsertedId,
            content_hash: options.existingHash,
            crawl_content_hash: options.existingCrawlHash ?? null,
            category: 'informatica',
          }
        : null,
    error: null,
  });

  const eqChain = {
    eq: vi.fn().mockReturnThis(),
    maybeSingle,
  };

  const selectChain = {
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue(eqChain),
    }),
  };

  const from = vi.fn((table: string) => {
    if (table === 'listings') {
      return {
        ...selectChain,
        upsert,
        update: touchUpdate,
      };
    }
    return selectChain;
  });

  return {
    supabase: { from } as unknown as SupabaseClient,
    upsert,
    maybeSingle,
    touchUpdate,
    touchEq,
  };
}

describe('persistListing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refreshes expires_at when content_hash unchanged', async () => {
    const { supabase, upsert, touchUpdate, touchEq } = createMockSupabase({
      existingHash: baseListing.content_hash,
    });

    const result = await persistListing(supabase, baseListing);

    expect(result.result).toBe('skipped');
    expect(result.listingId).toBe('listing-uuid-1');
    expect(upsert).not.toHaveBeenCalled();
    expect(touchUpdate).toHaveBeenCalledOnce();
    expect(touchEq).toHaveBeenCalledWith('id', 'listing-uuid-1');
    const [touchRow] = touchUpdate.mock.calls[0];
    expect(touchRow.status).toBe('active');
    expect(touchRow.scraped_at).toBeDefined();
    expect(touchRow.expires_at).toBeDefined();
  });

  it('upserts new listing with geom WKT when coords present', async () => {
    const { supabase, upsert } = createMockSupabase({ existingHash: null });

    const result = await persistListing(supabase, baseListing);

    expect(result.result).toBe('inserted');
    expect(result.listingId).toBe('listing-uuid-1');
    expect(upsert).toHaveBeenCalledOnce();
    const [row, options] = upsert.mock.calls[0];
    expect(row.geom).toBe('SRID=4326;POINT(12.338 45.434)');
    expect(row.scraped_at).toBeDefined();
    expect(row.city).toBe('padova');
    expect(row.region).toBe('veneto');
    expect(row.category).toBe('informatica');
    expect(options).toEqual({ onConflict: 'source,external_id' });
  });

  it('writes crawl_content_hash on insert when provided', async () => {
    const { supabase, upsert } = createMockSupabase({ existingHash: null });
    const crawlHash = 'c'.repeat(64);

    await persistListing(supabase, { ...baseListing, crawl_content_hash: crawlHash });

    const [row] = upsert.mock.calls[0];
    expect(row.crawl_content_hash).toBe(crawlHash);
  });

  it('upserts with null geom when coords absent', async () => {
    const { supabase, upsert } = createMockSupabase({ existingHash: null });
    const noCoords = { ...baseListing, lat: null, lng: null, content_hash: 'b'.repeat(64) };

    const result = await persistListing(supabase, noCoords);

    expect(result.result).toBe('inserted');
    const [row] = upsert.mock.calls[0];
    expect(row.geom).toBeNull();
  });

  it('updates category on touch when crawl_content_hash changes (D-18-56)', async () => {
    const { supabase, touchUpdate } = createMockSupabase({
      existingHash: baseListing.content_hash,
      existingCrawlHash: 'd'.repeat(64),
    });
    const newCrawlHash = 'e'.repeat(64);

    await persistListing(supabase, {
      ...baseListing,
      category: 'arredamento-casalinghi',
      crawl_content_hash: newCrawlHash,
    });

    const [touchRow] = touchUpdate.mock.calls[0];
    expect(touchRow.crawl_content_hash).toBe(newCrawlHash);
    expect(touchRow.category).toBe('arredamento-casalinghi');
  });

  it('returns updated when existing row hash differs', async () => {
    const { supabase, upsert } = createMockSupabase({ existingHash: 'old-hash-value'.padEnd(64, '0') });

    const result = await persistListing(supabase, baseListing);

    expect(result.result).toBe('updated');
    expect(upsert).toHaveBeenCalledOnce();
  });
});

describe('persistBatch', () => {
  const raw = (id: string, overrides: Partial<RawListing> = {}): RawListing =>
    ({
      external_id: id,
      title: 'regalo lampada',
      description: 'ritiro a Padova',
      photo_url: 'https://images.sbito.it/test/lamp.jpg',
      external_url: `https://www.subito.it/informatica/lamp-padova-${id}.htm`,
      posted_at: '2026-07-25T10:00:00Z',
      lat: null,
      lng: null,
      ...overrides,
    }) as RawListing;

  function batchSupabase(options: Parameters<typeof createMockSupabase>[0] = { existingHash: null }) {
    const listings = createMockSupabase(options);
    const insertReject = vi.fn().mockResolvedValue({ error: null });
    const supabase = {
      from: (table: string) =>
        table === 'scrape_rejects' ? { insert: insertReject } : listings.supabase.from(table),
    } as unknown as SupabaseClient;
    return { supabase, insertReject, upsert: listings.upsert };
  }

  it.each([
    ['subito', { photo_url: 'not a url' }, 'schema_invalid: photo_url'],
    ['subito', { title: '', photo_url: 'not a url' }, 'schema_invalid: title, photo_url'],
    ['subito', { posted_at: 'yesterday-ish' }, 'schema_invalid: posted_at'],
    ['vinted', { source: 'vinted', price: '0.0', external_url: 'https://www.vinted.it/items/2', title: '' }, 'schema_invalid: title'],
  ])('rejects a %s listing that fails the schema and keeps the rest of the batch', async (_, bad, reason) => {
    const { supabase, insertReject, upsert } = batchSupabase();

    const stats = await persistBatch(supabase, [raw('1'), raw('2', bad as Partial<RawListing>), raw('3')], 'run-1');

    expect(stats).toEqual({ inserted: 2, updated: 0, skipped: 0, rejected: 1, schemaRejected: 1 });
    expect(upsert.mock.calls.map(([row]) => row.external_id)).toEqual(['1', '3']);
    expect(insertReject).toHaveBeenCalledOnce();
    expect(insertReject.mock.calls[0][0]).toMatchObject({
      scrape_run_id: 'run-1',
      external_id: '2',
      reject_reason: reason,
    });
  });

  it.each([
    ['subito', 'title', {}],
    ['subito', 'photo_url', {}],
    ['vinted', 'title', { source: 'vinted', price: '0.0', external_url: 'https://www.vinted.it/items/2' }],
    ['vinted', 'photo_url', { source: 'vinted', price: '0.0', external_url: 'https://www.vinted.it/items/2' }],
    ['wallapop', 'title', { source: 'wallapop', price: '0', external_url: 'https://it.wallapop.com/item/x-2' }],
    ['wallapop', 'photo_url', { source: 'wallapop', price: '0', external_url: 'https://it.wallapop.com/item/x-2' }],
    ['facebook', 'title', { source: 'facebook', price: '0', external_url: 'https://www.facebook.com/marketplace/item/2/' }],
    ['facebook', 'photo_url', { source: 'facebook', price: '0', external_url: 'https://www.facebook.com/marketplace/item/2/' }],
  ])('rejects a %s listing without a %s and keeps the rest', async (_, field, overrides) => {
    const { supabase, insertReject } = batchSupabase();
    const bad = raw('2', { ...overrides, [field]: undefined } as Partial<RawListing>);

    const stats = await persistBatch(supabase, [bad, raw('3')], 'run-1');

    expect(stats).toMatchObject({ inserted: 1, rejected: 1, schemaRejected: 1 });
    expect(insertReject.mock.calls[0][0].reject_reason).toBe(`schema_invalid: ${field}`);
  });

  it('does not count a listing that is not free as a schema reject', async () => {
    const { supabase } = batchSupabase();
    const paid = raw('2', { source: 'vinted', price: '4.35', external_url: 'https://www.vinted.it/items/2' });
    expect(await persistBatch(supabase, [paid], 'run-1')).toMatchObject({ rejected: 1, schemaRejected: 0 });
  });

  it('still stops when the database refuses a write', async () => {
    const { supabase } = batchSupabase({ existingHash: null, upsertError: new Error('connection lost') });
    await expect(persistBatch(supabase, [raw('1')], 'run-1')).rejects.toThrow('connection lost');
  });
});
