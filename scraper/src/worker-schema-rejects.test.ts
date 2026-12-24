import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RawListing } from './subito/extract.js';

const { loadSourceConfig, updateLastFullRefreshAt, updateNextRunAt, notifyOperator, crawl } = vi.hoisted(() => ({
  loadSourceConfig: vi.fn(),
  updateLastFullRefreshAt: vi.fn(),
  updateNextRunAt: vi.fn(),
  notifyOperator: vi.fn(),
  crawl: vi.fn(),
}));
vi.mock('./config-loader.js', async (original) => ({
  ...(await original<typeof import('./config-loader.js')>()),
  loadSourceConfig,
  updateLastFullRefreshAt,
  updateNextRunAt,
}));
vi.mock('./alert/notify.js', async (original) => ({
  ...(await original<typeof import('./alert/notify.js')>()),
  notifyOperator,
}));
vi.mock('./worker-proxy-fallback.js', async (original) => ({
  ...(await original<typeof import('./worker-proxy-fallback.js')>()),
  runSubitoCrawlWithProxyFallback: crawl,
}));
vi.mock('./translate/ingest.js', () => ({ translateBatch: vi.fn() }));

import { runSourceScrape } from './worker.js';

const listing = (n: number, valid: boolean): RawListing => ({
  external_id: String(n),
  title: 'regalo lampada',
  photo_url: valid ? 'https://images.sbito.it/x.jpg' : 'images/x.jpg',
  external_url: `https://www.subito.it/informatica/lampada-padova-${n}.htm`,
  posted_at: '2026-12-01T10:00:00Z',
  lat: 45.41,
  lng: 11.88,
  source_category_url: 'https://www.subito.it/annunci-veneto/regalo/informatica/padova/padova/',
});

/** Runs a full Subito scrape in which `bad` of `total` listings fail the schema. */
async function scrape(total: number, bad: number) {
  const listings = Array.from({ length: total }, (_, n) => listing(n, n >= bad));
  crawl.mockResolvedValue({
    fallbackDegraded: false,
    crawlResult: {
      rawListings: listings, selectorHitRate: 1, httpRequests: 1, listingsSkippedAtCrawl: 0,
      jsonFieldCompleteness: 1, blockedUrlCount: 0, detailCapDeferred: 0, crawlMode: 'full', urlBreakdown: [],
    },
  });
  const finished: Array<Record<string, unknown>> = [];
  const from = (table: string) => {
    const result = { data: table === 'scrape_runs' ? [{ listings_found: total }] : [], error: null };
    const query: Record<string, unknown> = {
      insert: () => query,
      upsert: () => query,
      update: (row: Record<string, unknown>) => (table === 'scrape_runs' && finished.push(row), query),
      single: async () => ({ data: { id: `${table}-1` }, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    for (const step of ['select', 'eq', 'in', 'gt', 'gte', 'not', 'order', 'limit', 'range']) query[step] = () => query;
    return query;
  };
  await runSourceScrape({ from } as unknown as SupabaseClient, 'subito');
  expect(finished).toHaveLength(1);
  return finished[0]!;
}

describe('a scrape in which listings fail the schema', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadSourceConfig.mockResolvedValue({
      implementationStatus: 'live', enabled: true, globalPause: false, preset: 'standard', intervalMinutes: 720,
      urls: ['https://www.subito.it/annunci-veneto/regalo/informatica/padova/padova/'],
      lastFullRefreshAt: null, fullRefreshHours: 24, earlyStopK: 5, proxyUrl: 'http://proxy.test:1', proxyUrls: [],
    });
  });

  it.each([[50, 50], [50, 26], [10, 6]])('of %i with %i invalid fails the run and alerts the operator', async (total, bad) => {
    const run = await scrape(total, bad);
    expect(run).toMatchObject({
      status: 'failed',
      failure_reason: `schema rejects ${bad}/${total}`,
      listings_found: total,
      listings_inserted: total - bad,
      listings_rejected: bad,
    });
    expect(notifyOperator).toHaveBeenCalledOnce();
    expect(notifyOperator.mock.calls[0][1]).toMatchObject({ failureCode: 'HIGH_SCHEMA_REJECTS', parsedCount: total });
    expect(updateLastFullRefreshAt).not.toHaveBeenCalled();
  });

  it.each([
    ['half', 50, 25],
    ['none', 50, 0],
    ['all of a very small run', 9, 9],
  ])('stays a success with %s invalid', async (_, total, bad) => {
    const run = await scrape(total, bad);
    expect(run).toMatchObject({ status: 'success', failure_reason: null, listings_rejected: bad });
    expect(notifyOperator).not.toHaveBeenCalled();
    expect(updateLastFullRefreshAt).toHaveBeenCalledOnce();
  });
});
