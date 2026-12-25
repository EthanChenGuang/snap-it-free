'use client';

import { useEffect } from 'react';
import { startFavorites } from '@/lib/favorites/store';
import { clearResumeState } from '@/lib/paywall/onboarding-flow';
import { releaseOtherPersonsDevice } from '@/lib/pwa/usePushSubscribe';
import { createClient } from '@/lib/supabase/client';
import { getSupabaseEnv } from '@/lib/supabase/env';

/** Headless, on every page — kept in its own chunk so the Supabase SDK stays out of the root layout. */
export function FavoritesMergeEffect() {
  useEffect(() => {
    startFavorites();
    if (!getSupabaseEnv()) return;
    let checkedFor: string | null = null;
    const {
      data: { subscription },
    } = createClient().auth.onAuthStateChange((event, session) => {
      // SIGNED_IN also comes with every return to the tab.
      const userId = session?.user.id ?? null;
      if (userId && userId !== checkedFor) void releaseOtherPersonsDevice();
      checkedFor = userId;
      // Not about favorites, but this listener runs on every page: the next person starts without these answers.
      if (event === 'SIGNED_OUT') clearResumeState();
    });
    return () => subscription.unsubscribe();
  }, []);
  return null;
}
