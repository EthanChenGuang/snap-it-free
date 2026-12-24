import type { IdRange, IdRangeFetcher } from './feed-window';

/** Wait before the first and second retry of a page, before jitter. */
const PAGE_RETRY_DELAYS_MS = [600, 1_800];
/** Retries shared by all pages of one load, so an outage costs a few extra requests and not a multiple. */
export const EXTRA_REQUESTS_PER_LOAD = 10;
/**
 * Only there to end a request that will never be answered, because nothing else can start while a load is in
 * flight. Long enough for a slow connection that still works: the first page travels alone, later pages share
 * the connection with up to five others.
 */
export const PAGE_TIMEOUT_MS = { first: 45_000, later: 180_000 };
/** Last part of the time limit, timed separately; see `withTimeout`. */
const TIMEOUT_GRACE_MS = 1_000;

type Page<T> = Awaited<ReturnType<IdRangeFetcher<T>>> & { status?: number };

/** Spreads out clients that failed together: 50% to 150% of `ms`. */
const jitter = (ms: number) => ms * (0.5 + Math.random());

/** Refused requests (bad key, bad query) fail the same way again. Lost connections, server errors and broken answers may not. */
const isWorthRetrying = (status = 0) => status < 400 || status === 408 || status === 429 || status >= 500;

/**
 * Wraps the page fetcher of one feed load: a failed page is retried up to twice before the load is given up.
 * No new page starts meanwhile, because a lost page makes the load worthless; its other requests are then
 * cancelled. Create one per load.
 */
export function createPageReader<T>(
  fetchRange: (range: IdRange, signal: AbortSignal) => PromiseLike<Page<T>>,
  callerSignal?: AbortSignal,
): IdRangeFetcher<T> {
  let retriesLeft = EXTRA_REQUESTS_PER_LOAD;
  let failure: Page<T> | null = null;
  const load = new AbortController();
  const recovering = new Set<Promise<unknown>>();

  const fail = (error: { message: string }) => {
    failure ??= { data: null, error };
    load.abort();
    return failure;
  };
  const onCallerAbort = () => fail({ message: 'feed load cancelled' });
  if (callerSignal?.aborted) onCallerAbort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

  const readOnce = async (range: IdRange): Promise<Page<T>> => {
    const page = await withTimeout((signal) => fetchRange(range, signal), range.after ? 'later' : 'first', load.signal);
    if (failure) return failure;
    return page === 'stopped' ? fail({ message: 'no answer from the listings API' }) : page;
  };

  const retry = async (range: IdRange, failedPage: Page<T>): Promise<Page<T>> => {
    let page = failedPage;
    for (const delay of PAGE_RETRY_DELAYS_MS) {
      if (failure) return failure;
      if (!isWorthRetrying(page.status) || retriesLeft === 0) break;
      retriesLeft -= 1;
      await wait(jitter(delay), load.signal);
      if (failure) return failure;
      page = await readOnce(range);
      if (!page.error) return page;
    }
    return fail(page.error!);
  };

  return async (range) => {
    while (recovering.size > 0 && !failure) await Promise.race(recovering);
    if (failure) return failure;
    const page = await readOnce(range);
    if (!page.error) return page;
    const recovery = retry(range, page);
    recovering.add(recovery);
    return recovery.finally(() => recovering.delete(recovery));
  };
}

/**
 * Resolves to 'stopped' at the time limit or when the load is cancelled, even if the request ignores its abort
 * signal: with the paywall on, supabase-js may first wait for a session refresh, which cannot be aborted.
 */
async function withTimeout<P>(
  request: (signal: AbortSignal) => PromiseLike<P>,
  kind: keyof typeof PAGE_TIMEOUT_MS,
  loadSignal: AbortSignal,
): Promise<P | 'stopped'> {
  const controller = new AbortController();
  let stop = () => {};
  const stopped = new Promise<'stopped'>((resolve) => {
    stop = () => {
      resolve('stopped');
      controller.abort();
    };
  });
  loadSignal.addEventListener('abort', stop, { once: true });
  // In two steps: after a phone has frozen the page, the overdue first timer runs before a waiting answer is
  // delivered, and the second one leaves time for it.
  let timer = setTimeout(() => {
    timer = setTimeout(stop, TIMEOUT_GRACE_MS);
  }, PAGE_TIMEOUT_MS[kind] - TIMEOUT_GRACE_MS);
  try {
    return await Promise.race([request(controller.signal), stopped]);
  } finally {
    clearTimeout(timer);
    loadSignal.removeEventListener('abort', stop);
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}
