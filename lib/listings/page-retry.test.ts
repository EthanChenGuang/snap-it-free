import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEED_PAGE_SIZE, fetchAllRowsNewestFirst, type IdRange } from './feed-window';
import { createPageReader, EXTRA_REQUESTS_PER_LOAD, PAGE_TIMEOUT_MS } from './page-retry';

type Row = { id: string; posted_at: string };
type Page = { data: Row[] | null; error: { message: string } | null; status?: number };

const first: IdRange = { after: null, upTo: null };
const ok: Page = { data: [], error: null, status: 200 };
const timeout: Page = { data: null, error: { message: 'canceling statement due to statement timeout' }, status: 500 };

function table(total: number): Row[] {
  return Array.from({ length: total }, (_, i) => ({
    id: `${(Math.imul(i + 1, 2654435761) >>> 0).toString(16).padStart(8, '0')}-0000-4000-8000-${i.toString(16).padStart(12, '0')}`,
    posted_at: `2026-11-01T10:00:00.${String(100000 + i)}+00:00`,
  })).sort((a, b) => (a.id < b.id ? -1 : 1));
}

const read = (rows: Row[], { after, upTo }: IdRange): Page => ({
  data: rows.filter((row) => (!after || row.id > after) && (!upTo || row.id <= upTo)).slice(0, FEED_PAGE_SIZE),
  error: null,
  status: 200,
});

/** Never answers, but rejects the way supabase-js reports it once its signal is aborted. */
const hang = (signal: AbortSignal) =>
  new Promise<Page>((resolve) => {
    signal.addEventListener('abort', () => resolve({ data: null, error: { message: 'AbortError: aborted' }, status: 0 }));
  });

describe('createPageReader', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    expect(vi.getTimerCount()).toBe(0);
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('retries a failed page twice, after a short jittered delay', async () => {
    const fetchRange = vi.fn(async () => timeout);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const result = createPageReader<Row>(fetchRange)(first);
    await vi.advanceTimersByTimeAsync(299);
    expect(fetchRange).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchRange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(899);
    expect(fetchRange).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchRange).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchRange).toHaveBeenCalledTimes(3);
    expect((await result).error?.message).toContain('statement timeout');
  });

  it('does not repeat a request the server refused', async () => {
    const fetchRange = vi.fn(async () => ({ ...timeout, status: 401 }));
    await createPageReader<Row>(fetchRange)(first);
    expect(fetchRange).toHaveBeenCalledTimes(1);
  });

  it('completes the feed when one page fails once, for one extra request', async () => {
    const rows = table(FEED_PAGE_SIZE * 8);
    const load = async (failAt: number) => {
      let calls = 0;
      const loading = fetchAllRowsNewestFirst<Row>(
        createPageReader<Row>(async (range) => (++calls === failAt ? timeout : read(rows, range))),
      );
      await vi.runAllTimersAsync();
      return { result: await loading, calls };
    };
    const clean = await load(0);
    const withFailure = await load(5);
    expect(withFailure.result).toEqual(clean.result);
    expect(clean.result.data).toHaveLength(rows.length);
    expect(withFailure.calls).toBe(clean.calls + 1);
  });

  it('keeps every row that stays live when rows come and go during a retry', async () => {
    const all = table(FEED_PAGE_SIZE * 6);
    const added = new Set(all.filter((_, i) => i % 10 === 3).map((row) => row.id));
    const expired = new Set(all.filter((_, i) => i % 10 === 7).map((row) => row.id));
    let calls = 0;
    const loading = fetchAllRowsNewestFirst<Row>(
      createPageReader<Row>(async (range) => {
        calls += 1;
        if (calls % 4 === 0) return timeout;
        const changed = calls > 5;
        return read(all.filter((row) => (changed ? !expired.has(row.id) : !added.has(row.id))), range);
      }),
    );
    await vi.runAllTimersAsync();
    const { data, error } = await loading;
    expect(error).toBeNull();
    const ids = new Set(data.map((row) => row.id));
    expect(ids.size).toBe(data.length);
    expect(all.filter((row) => !added.has(row.id) && !expired.has(row.id) && !ids.has(row.id))).toEqual([]);
  });

  it('bounds the extra requests of one load, however many pages fail', async () => {
    const rows = table(FEED_PAGE_SIZE * 40);
    let cleanCalls = 0;
    await fetchAllRowsNewestFirst<Row>(async (range) => {
      cleanCalls += 1;
      return read(rows, range);
    });

    // Every page fails exactly once: far more failures than the load may repeat.
    const seen = new Set<string>();
    let calls = 0;
    const loading = fetchAllRowsNewestFirst<Row>(
      createPageReader<Row>(async (range) => {
        calls += 1;
        const key = JSON.stringify(range);
        if (seen.has(key)) return read(rows, range);
        seen.add(key);
        return timeout;
      }),
    );
    await vi.runAllTimersAsync();
    expect((await loading).error?.message).toContain('statement timeout');
    expect(calls).toBeGreaterThan(EXTRA_REQUESTS_PER_LOAD);
    expect(calls).toBeLessThanOrEqual(cleanCalls + EXTRA_REQUESTS_PER_LOAD);
  });

  it('gives up on a request that never answers, without repeating it', async () => {
    const fetchRange = vi.fn((_: IdRange, signal: AbortSignal) => hang(signal));
    const result = createPageReader<Row>(fetchRange)(first);
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS.first - 1);
    expect(fetchRange.mock.calls[0][1].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await result).error?.message).toContain('no answer');
    expect(fetchRange).toHaveBeenCalledTimes(1);
  });

  it('allows later pages, which share the connection, four times as long', async () => {
    expect(PAGE_TIMEOUT_MS).toEqual({ first: 45_000, later: 180_000 });
    let outcome = 'pending';
    void createPageReader<Row>((_, signal) => hang(signal))({ after: 'x', upTo: null }).then((page) => (outcome = page.error!.message));
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS.later - 1);
    expect(outcome).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toContain('no answer');
  });

  it('completes on a connection of 300 kbit/s shared by all pages in flight', async () => {
    const rows = table(FEED_PAGE_SIZE * 41);
    const pageKbit = 500 * 8;
    const pages: Array<{ left: number; done: () => void }> = [];
    const tick = setInterval(() => {
      const share = 300 / pages.length;
      for (const page of [...pages]) {
        page.left -= share;
        if (page.left > 0) continue;
        pages.splice(pages.indexOf(page), 1);
        page.done();
      }
    }, 1_000);
    const loading = fetchAllRowsNewestFirst<Row>(
      createPageReader<Row>(
        (range, signal) =>
          new Promise((resolve) => {
            pages.push({ left: pageKbit, done: () => resolve(read(rows, range)) });
            signal.addEventListener('abort', () => resolve({ data: null, error: { message: 'aborted' }, status: 0 }));
          }),
      ),
    );
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    clearInterval(tick);
    const { data, error } = await loading;
    expect(error).toBeNull();
    expect(data).toHaveLength(rows.length);
  });

  it.each([0, 200, 408, 429, 500, 503])('retries an error with status %d', async (status) => {
    const fetchRange = vi.fn().mockResolvedValueOnce({ ...timeout, status }).mockResolvedValue(ok);
    const result = createPageReader<Row>(fetchRange)(first);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await result).toBe(ok);
  });

  it('ends at the limit even if the request ignores its abort signal', async () => {
    let outcome = 'pending';
    void createPageReader<Row>(() => new Promise<Page>(() => {}))(first).then((page) => (outcome = page.error!.message));
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS.first);
    expect(outcome).toContain('no answer');
  });

  it('accepts an answer that was waiting while the phone had the page frozen past the limit', async () => {
    let arrive = (_: Page) => {};
    const result = createPageReader<Row>(() => new Promise<Page>((resolve) => (arrive = resolve)))(first);
    // On waking, the overdue timer runs first and the answer is delivered just after it.
    vi.setSystemTime(Date.now() + 10 * PAGE_TIMEOUT_MS.first);
    vi.advanceTimersToNextTimer();
    arrive(ok);
    expect(await result).toBe(ok);
  });

  it('starts no new pages while a failed page is being retried', async () => {
    const reads: string[] = [];
    const readPage = createPageReader<Row>(async ({ after }) => {
      reads.push(after!);
      return after === 'bad' && reads.length === 1 ? timeout : ok;
    });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const bad = readPage({ after: 'bad', upTo: null });
    await vi.advanceTimersByTimeAsync(1);
    const next = readPage({ after: 'next', upTo: null });
    await vi.advanceTimersByTimeAsync(598);
    expect(reads).toEqual(['bad']);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toEqual(['bad', 'bad', 'next']);
    expect([await bad, await next]).toEqual([ok, ok]);
  });

  it('cancels the other pages once one is lost, and reports the original error', async () => {
    const signals: AbortSignal[] = [];
    const readPage = createPageReader<Row>((range, signal) => {
      signals.push(signal);
      return range.after === 'bad' ? Promise.resolve({ ...timeout, status: 400 }) : hang(signal);
    });
    const pending = readPage({ after: 'slow', upTo: null });
    const lost = await readPage({ after: 'bad', upTo: null });
    expect(signals[0].aborted).toBe(true);
    expect((await pending).error).toEqual(lost.error);
    await readPage({ after: 'later', upTo: null });
    expect(signals).toHaveLength(2);
  });

  it.each(['request', 'delay'])('stops at once when the caller aborts during a %s', async (during) => {
    const caller = new AbortController();
    const fetchRange = vi.fn((_: IdRange, signal: AbortSignal) => (during === 'request' ? hang(signal) : Promise.resolve(timeout)));
    const result = createPageReader<Row>(fetchRange, caller.signal)(first);
    await vi.advanceTimersByTimeAsync(10);
    caller.abort();
    expect((await result).error).not.toBeNull();
    expect(fetchRange).toHaveBeenCalledTimes(1);
  });

  it('passes a good page through untouched', async () => {
    expect(await createPageReader<Row>(async () => ok)(first)).toBe(ok);
  });
});
