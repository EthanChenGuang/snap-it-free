'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthPromptModal } from '@/components/ugc/AuthPromptModal';
import { Button } from '@/components/ui/button';
import { RubberbandScroll } from '@/components/ui/RubberbandScroll';
import { ListListingCard } from '@/components/listings/ListListingCard';
import { pruneMissingFavoriteIds } from '@/lib/favorites/storage';
import { getFavoritesSnapshot } from '@/lib/favorites/store';
import { useFavorites } from '@/lib/favorites/useFavorites';
import { fetchListingsByIdsClient } from '@/lib/listings/client-queries';
import type { ListingRow } from '@/lib/listings/types';
import { useMessages } from '@/lib/i18n/useMessages';

/** Longer than this counts as failed, so that the page never waits for good. */
const LOAD_TIMEOUT_MS = 20_000;

export function FavoritesPageClient() {
  const { messages } = useMessages();

  const { favoriteIds, userId, isAuthed, status, refresh } = useFavorites();
  /** The listings of one person's favourites. Never shown for another person. */
  const [list, setList] = useState<{ userId: string | null; rows: ListingRow[] } | null>(null);
  /** Whose listings could not be read. */
  const [failedFor, setFailedFor] = useState<string | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [authOpen, setAuthOpen] = useState(false);

  const current = list && list.userId === userId ? list : null;
  const listings = (current?.rows ?? []).filter((listing) => favoriteIds.includes(listing.id));
  const known = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (userId === undefined || status !== 'ready') return;
    // Removing one needs no request, and one that is gone from the site is not asked for again.
    if (current && favoriteIds.every((id) => known.current.has(id))) return;
    let cancelled = false;
    void (async () => {
      try {
        const rows = favoriteIds.length === 0 ? [] : await fetchListingsByIdsClient(favoriteIds, AbortSignal.timeout(LOAD_TIMEOUT_MS));
        if (cancelled) return;
        known.current = new Set(favoriteIds);
        setList({ userId, rows });
        setFailedFor(undefined);
        if (userId === null) {
          pruneMissingFavoriteIds(favoriteIds, rows.map((row) => row.id));
        }
      } catch {
        if (!cancelled) setFailedFor(userId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, current, favoriteIds, status, userId]);

  useEffect(() => {
    // Coming from a page that already had the list: it may have changed on another device. Otherwise it is being read now.
    const { status: before, userId: person } = getFavoritesSnapshot();
    if (before === 'ready' && person) void refresh();
  }, [refresh]);

  const retry = useCallback(() => {
    setAttempt((count) => count + 1);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    // The favourites themselves are read again by the store.
    const onOnline = () => setAttempt((count) => count + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const syncBanner = !isAuthed && listings.length > 0 ? (
    <div className="mb-space-md flex flex-wrap items-center justify-between gap-space-sm rounded border border-outline-variant bg-surface-container px-space-md py-space-sm">
      <p className="text-body-sm text-on-surface-variant">{messages.favorites.syncBanner}</p>
      <Button type="button" variant="secondary" size="sm" onClick={() => setAuthOpen(true)}>
        {messages.favorites.syncCta}
      </Button>
    </div>
  ) : null;

  const error = !current && (status === 'error' || (userId !== undefined && failedFor === userId));
  if (!current && !error) {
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
        <Button type="button" variant="secondary" onClick={retry}>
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
