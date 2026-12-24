import type { IdRange, IdRangeFetcher } from './feed-window';

/** Wait before the first and second retry of a page, before jitter. */
const PAGE_RETRY_DELAYS_MS = [600, 1_800];
/** Retries shared by all pages of one load, so an outage costs a few extra requests and not a multiple. */
export const EXTRA_REQUESTS_PER_LOAD = 10;
/**
 * A stalled connection may never answer, and nothing else can start while a load is in flight. The first page
 * travels alone; later pages share the connection with up to five others, so they get longer.
 */
export const PAGE_TIMEOUT_MS = { first: 30_000, later: 60_000 };

type Page<T> = Awaited<ReturnType<IdRangeFetcher<T>>> & { status?: number };

/** Spreads out clients that failed together: 50% to 150% of `ms`. */
const jitter = (ms: number) => ms * (0.5 + Math.random());

/** Refused requests (bad key, bad query) fail the same way again; lost connections and server errors may not. */
const isWorthRetrying = (status = 0) => status === 0 || status === 408 || status === 429 || status >= 500;

/**
 * Wraps the page fetcher of one feed load: a failed page is retried up to twice before the load is given up.
 * Once a page is lost the load is worthless, so its other requests are cancelled. Create one per load.
 */
export function createPageReader<T>(
  fetchRange: (range: IdRange, signal: AbortSignal) => PromiseLike<Page<T>>,
  callerSignal?: AbortSignal,
): IdRangeFetcher<T> {
  let retriesLeft = EXTRA_REQUESTS_PER_LOAD;
  let failure: Page<T> | null = null;
  const load = new AbortController();

  const fail = (error: { message: string }) => {
    failure ??= { data: null, error };
    load.abort();
    return failure;
  };
  const onCallerAbort = () => fail({ message: 'feed load cancelled' });
  if (callerSignal?.aborted) onCallerAbort();
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

  return async (range) => {
    for (let attempt = 0; ; attempt += 1) {
      if (failure) return failure;
      const page = await withTimeout((signal) => fetchRange(range, signal), range.after ? 'later' : 'first', load.signal);
      if (failure) return failure;
      if (page === 'timeout') return fail({ message: 'no answer from the listings API' });
      if (!page.error) return page;
      if (!isWorthRetrying(page.status) || attempt >= PAGE_RETRY_DELAYS_MS.length || retriesLeft === 0) {
        return fail(page.error);
      }
      retriesLeft -= 1;
      await wait(jitter(PAGE_RETRY_DELAYS_MS[attempt]), load.signal);
    }
  };
}

async function withTimeout<P>(
  request: (signal: AbortSignal) => PromiseLike<P>,
  kind: keyof typeof PAGE_TIMEOUT_MS,
  loadSignal: AbortSignal,
): Promise<P | 'timeout'> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  let timedOut = false;
  loadSignal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    abort();
  }, PAGE_TIMEOUT_MS[kind]);
  try {
    const page = await request(controller.signal);
    return timedOut ? 'timeout' : page;
  } finally {
    clearTimeout(timer);
    loadSignal.removeEventListener('abort', abort);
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
