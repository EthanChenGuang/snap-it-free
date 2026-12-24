'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchActiveListingsClient } from './client-queries';
import type { ListingRow } from './types';

const DEFAULT_POLL_INTERVAL_MS = 300_000;
/** While the full feed has never loaded, retry sooner than the poll: 5 s, 10 s, 20 s... */
const FIRST_RETRY_DELAY_MS = 5_000;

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
  const [failedLoads, setFailedLoads] = useState(0);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const next = await fetchActiveListingsClient();
      setListings((prev) => (next.length > 0 || prev.length === 0 ? next : prev));
      setTotalCount(next.length);
      setHasLoaded(true);
    } catch {
      // Keep last good snapshot on transient fetch errors
      setFailedLoads((count) => count + 1);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (initialListings.length === 0) {
      return;
    }
    setListings((prev) =>
      prev.length > initialListings.length ? prev : initialListings,
    );
  }, [initialListings]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (hasLoaded || failedLoads === 0) return;
    const delay = Math.min(FIRST_RETRY_DELAY_MS * 2 ** (failedLoads - 1), intervalMs);
    const timer = window.setTimeout(() => void refresh(), delay);
    return () => window.clearTimeout(timer);
  }, [failedLoads, hasLoaded, intervalMs, refresh]);

  useEffect(() => {
    setTotalCount(initialTotalCount);
  }, [initialTotalCount]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refresh();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs, refresh]);

  return { listings, totalCount, refresh, isRefreshing, hasLoaded };
}
