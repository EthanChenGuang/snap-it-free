'use client';

import { useEffect } from 'react';
import { markMatchOpened, OPENED_FROM_PUSH_HASH } from '@/lib/alerts/open-match';

/** Marks the match read when a push opened this listing. */
export function MatchOpenedFromPush({ listingId }: { listingId: string }) {
  useEffect(() => {
    if (window.location.hash === OPENED_FROM_PUSH_HASH) void markMatchOpened(listingId);
  }, [listingId]);
  return null;
}
