'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchActiveListingsClient } from './client-queries';
import type { ListingRow } from './types';

const DEFAULT_POLL_INTERVAL_MS = 300_000;
/** While the full feed has never loaded, retry sooner than the poll: 5 s, 10 s, 20 s... */
const FIRST_RETRY_DELAY_MS = 5_000;

/** Spreads out clients that failed together: 75% to 125% of `ms`. */
const jitter = (ms: number) => ms * (0.75 + Math.random() * 0.5);

export type UseListingsPollOptions = {
  intervalMs?: number;
  initialTotalCount?: number | null;
};

export function useListingsPoll(
  initialListings: ListingRow[],
  intervalMsOrOptions: number | UseListingsPollOptions = DEFAULT_POLL_INTERVAL_MS,
) {
  const intervalMs =
    typeof intervalMsOrOptions === 'number'
      ? intervalMsOrOptions
      : (intervalMsOrOptions.intervalMs ?? DEFAULT_POLL_INTERVAL_MS);
  const initialTotalCount =
    typeof intervalMsOrOptions === 'number'
      ? null
      : (intervalMsOrOptions.initialTotalCount ?? null);

  const [listings, setListings] = useState(initialListings);
  const [totalCount, setTotalCount] = useState<number | null>(initialTotalCount);
  const [isRefreshing, setIsRefreshing] = useState(false);
  /**
   * False until a client fetch of the full feed succeeds (the SSR batch is only the newest rows). A failed
   * fetch leaves it false, so callers never present a failure as "no items".
   */
  const [hasLoaded, setHasLoaded] = useState(false);
  /** Failed loads in a row since the last success. */
  const [failedLoads, setFailedLoads] = useState(0);
  const loadRef = useRef<(() => Promise<void>) | null>(null);

  /** Loads now, or joins the load already in flight. Settles when that load ends, whether or not it worked. */
  const refresh = useCallback(async () => loadRef.current?.(), []);

  useEffect(() => {
    if (initialListings.length === 0) {
      return;
    }
    setListings((prev) =>
      prev.length > initialListings.length ? prev : initialListings,
    );
  }, [initialListings]);

  // One scheduler for first load, retry and poll: the next load is only timed once the previous one has ended,
  // so there is never more than one load in flight or one timer pending.
  useEffect(() => {
    const unmounted = new AbortController();
    let inFlight: Promise<void> | null = null;
    let timer: number | undefined;
    let nextLoadAt = 0;
    let lastEndedAt = 0;
    let loaded = false;
    let failed = false;
    let backOffSteps = 0;

    const schedule = (delay: number) => {
      window.clearTimeout(timer);
      nextLoadAt = Date.now() + delay;
      timer = window.setTimeout(() => {
        // A hidden page needs no fresh data; onWake catches up once it is visible.
        if (!document.hidden) void load(true);
      }, delay);
    };

    const run = async (automatic: boolean) => {
      setIsRefreshing(true);
      try {
        const next = await fetchActiveListingsClient(unmounted.signal);
        if (unmounted.signal.aborted) return;
        setListings((prev) => (next.length > 0 || prev.length === 0 ? next : prev));
        setTotalCount(next.length);
        setHasLoaded(true);
        setFailedLoads(0);
        loaded = true;
        failed = false;
      } catch {
        if (unmounted.signal.aborted) return;
        // Keep last good snapshot on transient fetch errors
        setFailedLoads((count) => count + 1);
        failed = true;
        // Tapping "retry" must not push the next automatic retry further away.
        if (automatic || backOffSteps === 0) backOffSteps += 1;
      }
      inFlight = null;
      lastEndedAt = Date.now();
      setIsRefreshing(false);
      schedule(loaded ? intervalMs : jitter(Math.min(FIRST_RETRY_DELAY_MS * 2 ** (backOffSteps - 1), intervalMs)));
    };

    const load = (automatic: boolean) => {
      if (!inFlight) {
        window.clearTimeout(timer);
        inFlight = run(automatic);
      }
      return inFlight;
    };

    /** Back online or visible again: run an overdue load, or bring the pending retry forward. */
    const onWake = () => {
      if (inFlight || document.hidden) return;
      const now = Date.now();
      const retryAt = failed && !loaded ? lastEndedAt + FIRST_RETRY_DELAY_MS : nextLoadAt;
      const due = Math.min(nextLoadAt, retryAt);
      if (due < nextLoadAt || due <= now) schedule(Math.max(0, due - now));
    };

    loadRef.current = () => load(false);
    void load(true);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      loadRef.current = null;
      unmounted.abort();
      window.clearTimeout(timer);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [intervalMs]);

  useEffect(() => {
    setTotalCount(initialTotalCount);
  }, [initialTotalCount]);

  return { listings, totalCount, refresh, isRefreshing, hasLoaded, failedLoads };
}
