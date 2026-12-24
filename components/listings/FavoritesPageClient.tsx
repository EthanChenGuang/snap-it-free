'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AuthPromptModal } from '@/components/ugc/AuthPromptModal';
import { Button } from '@/components/ui/button';
import { RubberbandScroll } from '@/components/ui/RubberbandScroll';
import { ListListingCard } from '@/components/listings/ListListingCard';
import {
  FAVORITES_CHANGE_EVENT,
  claimFavoriteIds,
  pruneMissingFavoriteIds,
  readFavoriteIds,
} from '@/lib/favorites/storage';
import { fetchListingsByIdsClient } from '@/lib/listings/client-queries';
import type { ListingRow } from '@/lib/listings/types';
import { createClient } from '@/lib/supabase/client';
import { useMessages } from '@/lib/i18n/useMessages';

/** Longer than this counts as failed, so that the page never waits for good. */
const LOAD_TIMEOUT_MS = 20_000;

/** Throws when the account's favourites cannot be read: the ids on the device may be older, or another person's. */
async function fetchFavoriteIds(isAuthed: boolean): Promise<string[]> {
  if (!isAuthed) return readFavoriteIds();
  const response = await fetch('/api/favorites', { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`favorites ${response.status}`);
  const data = (await response.json()) as { listingIds?: string[] };
  return data.listingIds ?? [];
}

export function FavoritesPageClient() {
  const { messages } = useMessages();

  const [listings, setListings] = useState<ListingRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const latestLoad = useRef(0);
  /** Whose list is on the screen; undefined before the first one. */
  const shownFor = useRef<string | null | undefined>(undefined);
  const [isAuthed, setIsAuthed] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const handleUnfavorite = useCallback((listingId: string) => {
    setListings((prev) => prev.filter((listing) => listing.id !== listingId));
  }, []);

  const loadFavorites = useCallback(async (session: Session | null) => {
    const load = ++latestLoad.current;
    const userId = session?.user.id ?? null;
    claimFavoriteIds(userId);
    setIsAuthed(userId !== null);
    if (shownFor.current !== undefined && shownFor.current !== userId) {
      // Another person: their predecessor's list goes at once.
      shownFor.current = undefined;
      setListings([]);
      setLoaded(false);
    }
    try {
      const ids = await fetchFavoriteIds(userId !== null);
      const rows = ids.length === 0 ? [] : await fetchListingsByIdsClient(ids, AbortSignal.timeout(LOAD_TIMEOUT_MS));
      if (load !== latestLoad.current) return;
      if (userId === null) {
        pruneMissingFavoriteIds(ids, rows.map((row) => row.id));
      }
      shownFor.current = userId;
      setListings(rows);
      setError(false);
    } catch {
      if (load !== latestLoad.current) return;
      // A list this person already sees stays.
      setError(shownFor.current === undefined);
    }
    setLoaded(true);
  }, []);

  const reload = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await createClient().auth.getSession();
    if (sessionError) {
      // An expired session that cannot be renewed offline: signed in or not is unknown, so this is no empty list.
      setError(shownFor.current === undefined);
      setLoaded(true);
      return;
    }
    await loadFavorites(session);
  }, [loadFavorites]);

  useEffect(() => {
    void reload();

    const onFavoritesChange = () => {
      const ids = new Set(readFavoriteIds());
      setListings((prev) => prev.filter((listing) => ids.has(listing.id)));
      void reload();
    };
    window.addEventListener(FAVORITES_CHANGE_EVENT, onFavoritesChange);
    const onOnline = () => void reload();
    window.addEventListener('online', onOnline);

    const {
      data: { subscription },
    } = createClient().auth.onAuthStateChange((event, session) => {
      // `reload` above covers the first one, which cannot tell a failed renewal from being signed out.
      if (event !== 'INITIAL_SESSION') void loadFavorites(session);
    });

    return () => {
      window.removeEventListener(FAVORITES_CHANGE_EVENT, onFavoritesChange);
      window.removeEventListener('online', onOnline);
      subscription.unsubscribe();
    };
  }, [loadFavorites, reload]);

  const syncBanner = !isAuthed && listings.length > 0 ? (
    <div className="mb-space-md flex flex-wrap items-center justify-between gap-space-sm rounded border border-outline-variant bg-surface-container px-space-md py-space-sm">
      <p className="text-body-sm text-on-surface-variant">{messages.favorites.syncBanner}</p>
      <Button type="button" variant="secondary" size="sm" onClick={() => setAuthOpen(true)}>
        {messages.favorites.syncCta}
      </Button>
    </div>
  ) : null;

  if (!loaded) {
    return (
      <main className="flex h-full items-center justify-center px-gutter">
        <p className="text-body-md text-on-surface-variant">{messages.list.refreshing}</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex flex-col items-center gap-space-md px-gutter py-space-xl text-center">
        <p className="text-body-md text-on-surface-variant">{messages.favorites.loadError}</p>
        <Button type="button" variant="secondary" onClick={() => void reload()}>
          {messages.favorites.retry}
        </Button>
      </main>
    );
  }

  if (listings.length === 0) {
    return (
      <>
        <main className="flex h-full flex-col overflow-hidden px-gutter pb-space-xl pt-space-md">
          <RubberbandScroll className="no-scrollbar flex-1">
          <div className="border border-outline-variant bg-surface-container-lowest p-space-xl text-center">
            <span className="material-symbols-outlined mb-space-sm text-4xl text-on-surface-variant">
              favorite
            </span>
            <p className="text-body-md font-semibold text-on-surface">
              {messages.favorites.emptyTitle}
            </p>
            <p className="mt-space-xs text-label-sm text-on-surface-variant">
              {messages.favorites.emptyDescription}
            </p>
            {!isAuthed && (
              <Button
                type="button"
                className="mt-space-md"
                onClick={() => setAuthOpen(true)}
              >
                {messages.settings.signIn}
              </Button>
            )}
            <Link
              href="/"
              className="mt-space-md inline-block rounded border border-primary bg-primary px-space-md py-space-sm text-label-md font-medium text-on-primary hover:opacity-90"
            >
              {messages.feed.browseFeed}
            </Link>
          </div>
          </RubberbandScroll>
        </main>
        <AuthPromptModal
          open={authOpen}
          onOpenChange={setAuthOpen}
          redirectTo="/favorites"
          modalTitle={messages.auth.favoriteTitle}
        />
      </>
    );
  }

  return (
    <>
      <main className="flex h-full flex-col overflow-hidden">
        <RubberbandScroll className="no-scrollbar flex-1 px-gutter pb-space-xl pt-space-md">
          {syncBanner}
          <section className="grid grid-cols-2 gap-3">
            {listings.map((listing, index) => (
              <ListListingCard
                key={listing.id}
                listing={listing}
                priority={index < 6}
                onUnfavorite={handleUnfavorite}
              />
            ))}
          </section>
        </RubberbandScroll>
      </main>
      <AuthPromptModal
        open={authOpen}
        onOpenChange={setAuthOpen}
        redirectTo="/favorites"
        modalTitle={messages.auth.favoriteTitle}
      />
    </>
  );
}
