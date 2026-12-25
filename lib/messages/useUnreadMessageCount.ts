'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthSession } from '@/lib/auth/useAuthSession';
import {
  countUnreadConversations,
  INBOX_READ_CHANGE_EVENT,
  type InboxConversationPreview,
} from '@/lib/messages/inbox-read-state';

const POLL_INTERVAL_MS = 60_000;

export function useUnreadMessageCount() {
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
      const response = await fetch('/api/messages/conversations');
      if (response.status === 401) {
        setCount(0);
        return;
      }
      if (!response.ok) {
        return;
      }

      const payload = (await response.json()) as { conversations?: InboxConversationPreview[] };
      const conversations = payload.conversations ?? [];
      setCount(countUnreadConversations(conversations, userId));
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
    window.addEventListener(INBOX_READ_CHANGE_EVENT, onFocus);

    const timer = window.setInterval(() => {
      void refresh();
    }, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(INBOX_READ_CHANGE_EVENT, onFocus);
      window.clearInterval(timer);
    };
  }, [refresh, userId]);

  return { count: loaded && loaded.userId === userId ? loaded.count : 0 };
}
