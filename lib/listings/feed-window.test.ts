import { describe, expect, it, vi } from 'vitest';
import { FEED_LOOKBACK_DAYS, FEED_PAGE_SIZE, fetchPagedRows, feedLookbackSinceIso, fetchAllRowsNewestFirst } from './feed-window';

describe('feedLookbackSinceIso', () => {
  it('is 180 days before now', () => {
    const now = new Date('2026-09-06T12:00:00.000Z');
    expect(FEED_LOOKBACK_DAYS).toBe(180);
    expect(feedLookbackSinceIso(now)).toBe('2026-03-10T12:00:00.000Z');
  });
});

describe('fetchPagedRows', () => {
  it('stops after a short page', async () => {
    const fetchPage = vi.fn(async () => ({ data: [{ id: 1 }], error: null }));
    const result = await fetchPagedRows(fetchPage);
    expect(result.error).toBeNull();
    expect(result.data).toEqual([{ id: 1 }]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(0, FEED_PAGE_SIZE - 1);
  });

  it('walks past the 1000-row PostgREST cap', async () => {
    const page1 = Array.from({ length: FEED_PAGE_SIZE }, (_, i) => ({ id: i }));
    const page2 = [{ id: FEED_PAGE_SIZE }];
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({ data: page1, error: null })
      .mockResolvedValueOnce({ data: page2, error: null });

    const result = await fetchPagedRows(fetchPage);

    expect(result.data).toHaveLength(FEED_PAGE_SIZE + 1);
    expect(fetchPage).toHaveBeenNthCalledWith(1, 0, FEED_PAGE_SIZE - 1);
    expect(fetchPage).toHaveBeenNthCalledWith(2, FEED_PAGE_SIZE, FEED_PAGE_SIZE * 2 - 1);
  });

  it('returns the error and rows collected so far', async () => {
    const fetchPage = vi.fn(async () => ({ data: null, error: { message: 'boom' } }));
    const result = await fetchPagedRows(fetchPage);
    expect(result.error?.message).toBe('boom');
    expect(result.data).toEqual([]);
  });
});

describe('fetchAllRowsNewestFirst', () => {
  type Row = { id: string; posted_at: string };
  type Range = { after: string | null; upTo: string | null };

  /** Deterministic v4-like ids spread over the whole uuid space, with posted_at unrelated to id order. */
  function table(total: number, idPrefix = (i: number) => (Math.imul(i + 1, 2654435761) >>> 0)): Row[] {
    return Array.from({ length: total }, (_, i) => ({
      id: `${idPrefix(i).toString(16).padStart(8, '0')}-0000-4000-8000-${i.toString(16).padStart(12, '0')}`,
      posted_at: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00.${String(100000 + (i % 7))}+00:00`,
    }));
  }

  function source(data: Row[]) {
    const byId = [...data].sort((a, b) => (a.id < b.id ? -1 : 1));
    const calls: Range[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchRange = async ({ after, upTo }: Range) => {
      calls.push({ after, upTo });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      const rows = byId.filter((row) => (!after || row.id > after) && (!upTo || row.id <= upTo));
      return { data: rows.slice(0, FEED_PAGE_SIZE), error: null };
    };
    return { fetchRange, calls, max: () => maxInFlight };
  }

  const newestFirst = (data: Row[]) =>
    [...data]
      .sort((a, b) => (a.posted_at + a.id < b.posted_at + b.id ? 1 : -1))
      .map((row) => row.id);

  it('returns every row once, newest first with id as tie-break, reading slices concurrently', async () => {
    const data = table(FEED_PAGE_SIZE * 8 + 17);
    const src = source(data);
    const result = await fetchAllRowsNewestFirst(src.fetchRange);
    expect(result.error).toBeNull();
    expect(result.data.map((row) => row.id)).toEqual(newestFirst(data));
    expect(src.max()).toBeGreaterThan(1);
    expect(src.max()).toBeLessThanOrEqual(6);
    expect(src.calls.length).toBeLessThanOrEqual(13);
  });

  it('stops after one request when the first page is short', async () => {
    const data = table(12);
    const src = source(data);
    const result = await fetchAllRowsNewestFirst(src.fetchRange);
    expect(result.data.map((row) => row.id)).toEqual(newestFirst(data));
    expect(src.calls).toEqual([{ after: null, upTo: null }]);
  });

  it('is still complete when ids cluster and a slice holds more than one page', async () => {
    const clustered = table(FEED_PAGE_SIZE * 4, (i) => (i < FEED_PAGE_SIZE ? i * 4_000_000 : 0xf0000000 + (i % 50)));
    const result = await fetchAllRowsNewestFirst(source(clustered).fetchRange);
    expect(result.data.map((row) => row.id)).toEqual(newestFirst(clustered));
  });

  it('is still complete when the first page shares one id prefix', async () => {
    const samePrefix = table(FEED_PAGE_SIZE * 2 + 5, () => 0);
    const result = await fetchAllRowsNewestFirst(source(samePrefix).fetchRange);
    expect(result.data).toHaveLength(FEED_PAGE_SIZE * 2 + 5);
  });

  it('orders timestamps that differ only below a millisecond, in every length PostgREST returns', async () => {
    // Newest first. Ids run the other way, so falling back to the id tie-break gives the wrong order.
    const stamps = ['.123457', '.123456', '.1234', '.123', '.12', '.1', ''];
    const data = stamps.map((fraction, i) => ({
      id: `0000000${i}-0000-4000-8000-000000000000`,
      posted_at: `2026-11-01T10:00:00${fraction}+00:00`,
    }));
    const result = await fetchAllRowsNewestFirst(source(data).fetchRange);
    expect(result.data.map((row) => row.posted_at)).toEqual(data.map((row) => row.posted_at));
  });

  it('reports a failed slice instead of returning a partial feed as complete', async () => {
    const src = source(table(FEED_PAGE_SIZE * 5));
    const result = await fetchAllRowsNewestFirst<Row>(async (range) =>
      range.after && src.calls.length >= 3
        ? { data: null, error: { message: 'canceling statement due to statement timeout' } }
        : src.fetchRange(range),
    );
    expect(result.error?.message).toContain('statement timeout');
    expect(result.data).toEqual([]);
  });
});
