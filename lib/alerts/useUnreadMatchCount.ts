'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MATCHES_CHANGED_EVENT } from '@/lib/alerts/open-match';
import { useAuthSession } from '@/lib/auth/useAuthSession';

const POLL_INTERVAL_MS = 60_000;

export function useUnreadMatchCount() {
  const { user } = useAuthSession();
  const userId = user?.id ?? null;
  // Kept with the person it belongs to: the account can change without a new page.
  const [loaded, setLoaded] = useState<{ userId: string; count: number } | null>(null);
  const currentUserId = useRef(userId);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const setCount = (count: number) => {
      if (currentUserId.current === userId) setLoaded({ userId, count });
    };

    try {
      const response = await fetch('/api/alerts/matches/unread-count');
      if (response.status === 401) {
        setCount(0);
        return;
      }
      if (!response.ok) {
        return;
      }
      const payload = (await response.json()) as { count?: number };
      setCount(typeof payload.count === 'number' ? payload.count : 0);
    } catch {
      // Keep last good count on transient errors
    }
  }, [userId]);

  useEffect(() => {
    currentUserId.current = userId;
    void refresh();

    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);

    const onMatchesChanged = (event: Event) => {
      if ((event as CustomEvent).detail === 'opened') {
        setLoaded((current) => current && { ...current, count: Math.max(0, current.count - 1) });
      } else {
        void refresh();
      }
    };
    window.addEventListener(MATCHES_CHANGED_EVENT, onMatchesChanged);

    const timer = window.setInterval(() => {
      void refresh();
    }, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(MATCHES_CHANGED_EVENT, onMatchesChanged);
      window.clearInterval(timer);
    };
  }, [refresh, userId]);

  return { count: loaded && loaded.userId === userId ? loaded.count : 0 };
}
