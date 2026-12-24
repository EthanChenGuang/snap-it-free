import { SCRAPED_LISTING_TTL_DAYS } from './scraped-listing-ttl';

/** Feed shows listings posted within this window (matches scraped TTL). */
export const FEED_LOOKBACK_DAYS = SCRAPED_LISTING_TTL_DAYS;

/** PostgREST default max-rows — page through so the 6-month feed is complete. */
export const FEED_PAGE_SIZE = 1000;

export function feedLookbackSinceIso(now = new Date()): string {
  return new Date(now.getTime() - FEED_LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export async function fetchPagedRows<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => Promise<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await fetchPage(from, from + FEED_PAGE_SIZE - 1);
    if (error) {
      return { data: all, error };
    }

    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < FEED_PAGE_SIZE) {
      return { data: all, error: null };
    }
    from += FEED_PAGE_SIZE;
  }
}

export type IdRange = { after: string | null; upTo: string | null };

/**
 * Reads one page of at most FEED_PAGE_SIZE rows with `after < id <= upTo`, ordered by id ascending
 * (null = unbounded).
 */
export type IdRangeFetcher<T> = (
  range: IdRange,
) => Promise<{ data: T[] | null; error: { message: string } | null }>;

/** Slices are sized to be about 83% full, so random variation rarely needs a second read of a slice. */
const SLICE_HEADROOM = 1.2;
const MAX_SLICES = 256;
const ID_PREFIX_SPACE = 2 ** 32;

/**
 * Reads the complete feed, newest first, without OFFSET and without a row count.
 *
 * Paging by posted_at + OFFSET made Postgres read and sort every live listing again for each page (~42
 * full passes per visitor), which starved the other feed queries into statement timeouts. Ids are random
 * v4 uuids, so slicing the id space gives even pages, each a cheap primary-key range read. The first page
 * tells how dense the ids are and so how many slices the rest needs. Sorting happens here instead.
 */
export async function fetchAllRowsNewestFirst<T extends { id: string; posted_at: string }>(
  fetchRange: IdRangeFetcher<T>,
  concurrency = 6,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const first = await fetchRange({ after: null, upTo: null });
  if (first.error) return { data: [], error: first.error };
  const rows = [...(first.data ?? [])];
  if (rows.length < FEED_PAGE_SIZE) return { data: rows.sort(newestFirst), error: null };

  const slices = sliceRemainingIds(rows[rows.length - 1].id, rows.length);
  let next = 0;
  let error: { message: string } | null = null;
  const worker = async () => {
    while (next < slices.length && !error) {
      const { upTo, after: start } = slices[next++];
      let after = start;
      while (!error) {
        const page = await fetchRange({ after, upTo });
        if (page.error) {
          error = page.error;
          return;
        }
        const pageRows = page.data ?? [];
        rows.push(...pageRows);
        if (pageRows.length < FEED_PAGE_SIZE) break;
        after = pageRows[pageRows.length - 1].id;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, slices.length) }, worker));
  if (error) return { data: [], error };
  return { data: rows.sort(newestFirst), error: null };
}

/** Splits the ids above `lastId` evenly, given that `rowsSoFar` rows were found up to it. */
function sliceRemainingIds(lastId: string, rowsSoFar: number): IdRange[] {
  const start = Number.parseInt(lastId.slice(0, 8), 16);
  const span = ID_PREFIX_SPACE - start;
  const expectedRows = (rowsSoFar * span) / Math.max(start, 1);
  const count = Math.min(MAX_SLICES, Math.max(1, Math.ceil((expectedRows * SLICE_HEADROOM) / FEED_PAGE_SIZE)));

  const slices: IdRange[] = [];
  let after = lastId;
  let previous = start;
  for (let i = 1; i < count; i += 1) {
    const prefix = Math.floor(start + (span * i) / count);
    if (prefix <= previous) continue;
    const upTo = `${prefix.toString(16).padStart(8, '0')}-0000-0000-0000-000000000000`;
    slices.push({ after, upTo });
    after = upTo;
    previous = prefix;
  }
  slices.push({ after, upTo: null });
  return slices;
}

/**
 * posted_at desc, id desc: the order Postgres gave. Compared as text because Date would truncate the
 * microseconds. PostgREST drops trailing zeros (`10:00:00+00:00`, `10:00:00.12+00:00`), which still
 * compares correctly: the offset is always +00:00, and `+` sorts before `.` and before every digit.
 */
function newestFirst(a: { id: string; posted_at: string }, b: { id: string; posted_at: string }): number {
  if (a.posted_at !== b.posted_at) return a.posted_at < b.posted_at ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}
