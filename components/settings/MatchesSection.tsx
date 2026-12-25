'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { MatchListItem } from '@/app/api/alerts/matches/route';
import { markMatchOpened } from '@/lib/alerts/open-match';
import { isIOS, isIosPushDismissed, isStandalonePwa } from '@/lib/pwa/ios-detect';
import { useAuthSession } from '@/lib/auth/useAuthSession';
import { consumerCityLabelsFromMessages } from '@/lib/i18n/city-labels';
import { resolveListingTitle } from '@/lib/i18n/listing-fields';
import { useMessages } from '@/lib/i18n/useMessages';

function matchSummary(
  match: MatchListItem,
  { messages, zoneLabel }: Pick<ReturnType<typeof useMessages>, 'messages' | 'zoneLabel'>,
): string {
  const cityLabels = consumerCityLabelsFromMessages(messages);
  const place = match.zone
    ? zoneLabel(match.zone)
    : match.city
      ? cityLabels[match.city]
      : messages.settings.matches.zoneUnknown;
  const wanted = match.alertCity
    ? cityLabels[match.alertCity]
    : match.alertZone
      ? zoneLabel(match.alertZone)
      : messages.settings.zones.allCities;
  return [...new Set([place, match.keyword, wanted])].filter(Boolean).join(' · ');
}

/** Unread matches of a signed-in person. Nothing at all for everybody else, so the page looks the same without them. */
export function MatchesSection() {
  const { messages, language, zoneLabel } = useMessages();
  const { user } = useAuthSession();
  const userId = user?.id;
  const [loaded, setLoaded] = useState<{ userId: string; matches: MatchListItem[] } | null>(null);
  const section = useRef<HTMLElement>(null);
  const scrolled = useRef(false);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    const load = async () => {
      const response = await fetch('/api/alerts/matches').catch(() => null);
      if (!response?.ok) return;
      const { matches } = (await response.json()) as { matches: MatchListItem[] };
      if (current) setLoaded({ userId, matches });
    };
    void load();
    window.addEventListener('focus', load);
    return () => {
      current = false;
      window.removeEventListener('focus', load);
    };
  }, [userId]);

  const matches = loaded && loaded.userId === userId ? loaded.matches : [];
  const visible = matches.length > 0;

  // A push opens /settings#matches before the matches are there to scroll to.
  useEffect(() => {
    if (!visible || scrolled.current || window.location.hash !== '#matches') return;
    scrolled.current = true;
    section.current?.scrollIntoView();
  }, [visible]);

  if (!visible) return null;

  const showBadgeFallbackNote = isIOS() && !isStandalonePwa() && isIosPushDismissed();

  return (
    <section ref={section} id="matches" className="mb-space-xl scroll-mt-space-lg">
      <div className="mb-space-md">
        <h2 className="ml-space-xs text-label-md uppercase tracking-wider text-on-secondary-container">
          {messages.settings.matches.sectionTitle}
        </h2>
        {showBadgeFallbackNote && (
          <p className="mt-space-xs text-label-sm text-secondary">
            {messages.settings.matches.badgeFallbackNote}
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded border border-outline-variant bg-surface-container-lowest">
        <ul className="divide-y divide-outline-variant">
          {matches.map((match) => (
            <li key={match.listingId}>
              <Link
                href={`/listing/${match.listingId}`}
                onClick={() => void markMatchOpened(match.listingId)}
                className="flex flex-col gap-space-xs p-space-md transition-colors hover:bg-surface-container/60"
              >
                <p className="truncate text-body-md font-medium text-on-surface">{resolveListingTitle(match, language)}</p>
                <p className="text-label-sm text-secondary">{matchSummary(match, { messages, zoneLabel })}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
