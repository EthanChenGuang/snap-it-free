import type { SupabaseClient } from '@supabase/supabase-js';
import type { ConsumerCityKey } from '@/lib/geo/italian-cities';
import { OPENED_FROM_PUSH_HASH } from '@/lib/alerts/open-match';
import { selectEnabledAlerts } from '@/lib/alerts/db';
import { alertMatchesListing } from './matcher';
import { hasPublicPlace } from '@/lib/listings/filters';
import type { ListingRow, VeniceZone } from '@/lib/listings/types';
import { loadPushSubscriptions, sendMatchNotification } from '@/lib/notifications/web-push';
import { isPaywallFlagEnabled } from '@/lib/paywall/gate';
import { entitledUserIds } from '@/lib/subscriptions/store';
import { isQuietHoursActive, loadUserQuietHours } from '@/lib/user/notification-prefs';
import { buildMatchPushContent, buildMatchSummaryPushContent, loadUserLocales } from '@/lib/user/locale';
import type { AppLanguage } from '@/lib/settings/preferences';

/** The hosted API returns at most 1000 rows per request. */
const PAGE_SIZE = 1000;
/** Ids travel in the address of an update; 150 keep it below 6 kB. */
const MARK_SIZE = 150;
/** No new page after this. The route may run 60 s; one page and the pushes need a few of the rest. */
const TIME_BUDGET_MS = 40_000;
const MAX_PUSH_AGE_MS = 48 * 60 * 60 * 1000;
/** How long an event may wait for the translation of its listing. A match after it is still recent enough for a push. */
const MAX_TRANSLATION_WAIT_MS = 24 * 60 * 60 * 1000;

type MatchedListing = Pick<
  ListingRow,
  'id' | 'source' | 'title' | 'title_en' | 'title_zh' | 'zone' | 'city' | 'lat' | 'lng' | 'status' | 'posted_at' | 'expires_at'
>;

type PendingEvent = { id: string; created_at: string; listings: MatchedListing | null };

type EnabledAlert = {
  id: string;
  user_id: string;
  keyword: string | null;
  zone: VeniceZone | null;
  city: ConsumerCityKey | null;
};

type PushCandidate = { eventId: string; listing: MatchedListing; userIds: string[] };

export type MatchRunSummary = {
  processed: number;
  matches: number;
  /** People with a device who were sent a push; each gets at most one per run. */
  pushes: number;
  /** True when the time budget ended the run; the remaining events stay pending. */
  stoppedEarly: boolean;
  /** Events without a match so far, kept pending because their listing is not translated yet. */
  waiting: number;
};

function lacksTranslation(listing: MatchedListing): boolean {
  return listing.source !== 'ugc' && (!listing.title_en?.trim() || !listing.title_zh?.trim());
}

/** Takes events out of the queue and returns the ids this run took, so that no other run handles them as well. */
async function markProcessed(supabase: SupabaseClient, eventIds: string[]): Promise<Set<string>> {
  const taken = new Set<string>();
  for (let start = 0; start < eventIds.length; start += MARK_SIZE) {
    const { data, error } = await supabase
      .from('listing_events')
      .update({ status: 'processed', processed_at: new Date().toISOString() })
      .eq('status', 'pending')
      .in('id', eventIds.slice(start, start + MARK_SIZE))
      .select('id');
    if (error) console.error('[alerts] marking events failed, they stay pending:', error.message);
    for (const row of data ?? []) taken.add(row.id as string);
  }
  return taken;
}

/**
 * Sends each person one push. Marking comes right before sending, after every read: a failed read leaves the events
 * for the next run, and a repeated run never sends twice.
 */
async function pushMatches(
  supabase: SupabaseClient,
  candidates: PushCandidate[],
  localeByUser: Map<string, AppLanguage>,
): Promise<{ processed: number; pushes: number }> {
  if (candidates.length === 0) return { processed: 0, pushes: 0 };

  const matchedUserIds = [...new Set(candidates.flatMap((candidate) => candidate.userIds))];
  const entitled = isPaywallFlagEnabled() ? await entitledUserIds(supabase, matchedUserIds) : null;
  // Hard paywall: a push carries the listing title, so only subscribers get one. Matches are still stored.
  const allowedUserIds = entitled ? matchedUserIds.filter((id) => entitled.has(id)) : matchedUserIds;
  const quietHoursByUser = await loadUserQuietHours(supabase, allowedUserIds);
  const devicesByUser = await loadPushSubscriptions(supabase, allowedUserIds);

  const taken = await markProcessed(supabase, candidates.map((candidate) => candidate.eventId));
  const newestFirst = candidates
    .filter((candidate) => taken.has(candidate.eventId))
    .sort((a, b) => Date.parse(b.listing.posted_at) - Date.parse(a.listing.posted_at));

  const sent = await Promise.all(
    [...devicesByUser].map(async ([userId, devices]) => {
      const listings = newestFirst.filter((item) => item.userIds.includes(userId)).map((item) => item.listing);
      if (listings.length === 0 || isQuietHoursActive(quietHoursByUser.get(userId))) return false;

      const locale = localeByUser.get(userId) ?? 'zh';
      const [newest] = listings;
      const payload =
        listings.length === 1
          ? { ...buildMatchPushContent(newest, locale), url: `/listing/${newest.id}${OPENED_FROM_PUSH_HASH}` }
          : { ...buildMatchSummaryPushContent(newest, listings.length, locale), url: '/settings#matches' };
      await Promise.allSettled(devices.map((device) => sendMatchNotification(supabase, device, payload)));
      return true;
    }),
  );
  return { processed: taken.size, pushes: sent.filter(Boolean).length };
}

/**
 * D-106/D-136: match every pending listing_event against the enabled alerts, store the matches, push.
 * An event leaves the queue only after its matches are stored, so an interrupted run is repeated by the next one.
 *
 * With `waitForTranslation`, an event whose untranslated listing matches nobody stays pending for a later run, for at
 * most 24 hours. Nobody is kept waiting by it: whoever matches the original title gets their push now, and the event
 * is then done. That is also what keeps pushes single; the price is that others miss this listing by its translation.
 */
export async function processPendingListingEvents(
  supabase: SupabaseClient,
  { waitForTranslation = false }: { waitForTranslation?: boolean } = {},
): Promise<MatchRunSummary> {
  const startedAt = Date.now();
  const summary: MatchRunSummary = { processed: 0, matches: 0, pushes: 0, stoppedEarly: false, waiting: 0 };

  const { data: alertRows, error: alertsError } = await selectEnabledAlerts(supabase);
  if (alertsError) throw new Error(alertsError);
  const alerts = (alertRows ?? []) as EnabledAlert[];
  const localeByUser = await loadUserLocales(supabase, [...new Set(alerts.map((alert) => alert.user_id))]);

  const seen = new Set<string>();
  const candidates: PushCandidate[] = [];

  while (true) {
    if (Date.now() - startedAt >= TIME_BUDGET_MS) {
      summary.stoppedEarly = true;
      break;
    }

    // Oldest first, so events this run has seen but not marked come before all others.
    const unmarked = seen.size - summary.processed;
    const { data, error } = await supabase
      .from('listing_events')
      .select('id, created_at, listings(id, source, title, title_en, title_zh, zone, city, lat, lng, status, posted_at, expires_at)')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(unmarked, unmarked + PAGE_SIZE - 1);
    if (error) {
      // Before the first page nothing has happened yet. Later, the matches so far still deserve their push.
      if (seen.size === 0) throw new Error(error.message);
      console.error('[alerts] reading events failed, the rest stays pending:', error.message);
      break;
    }

    const events = ((data ?? []) as unknown as PendingEvent[]).filter((event) => !seen.has(event.id));
    if (events.length === 0) break;
    for (const event of events) seen.add(event.id);

    const done: string[] = [];
    const matched: string[] = [];
    const pageCandidates: PushCandidate[] = [];
    const rows: { user_id: string; alert_id: string; listing_id: string }[] = [];

    for (const { id: eventId, created_at: createdAt, listings: listing } of events) {
      const available =
        listing?.status === 'active' && Date.parse(listing.expires_at) > startedAt && hasPublicPlace(listing);
      const matches = available
        ? alerts.filter((alert) => alertMatchesListing(alert, listing, localeByUser.get(alert.user_id)))
        : [];
      if (
        waitForTranslation &&
        available &&
        matches.length === 0 &&
        lacksTranslation(listing) &&
        startedAt - Date.parse(createdAt) < MAX_TRANSLATION_WAIT_MS
      ) {
        summary.waiting += 1;
        continue;
      }
      if (!listing || matches.length === 0) {
        done.push(eventId);
        continue;
      }
      for (const alert of matches) rows.push({ user_id: alert.user_id, alert_id: alert.id, listing_id: listing.id });
      if (startedAt - Date.parse(listing.posted_at) <= MAX_PUSH_AGE_MS) {
        pageCandidates.push({ eventId, listing, userIds: [...new Set(matches.map((alert) => alert.user_id))] });
      } else {
        matched.push(eventId);
      }
    }

    if (rows.length > 0) {
      const { error: insertError } = await supabase
        .from('alert_matches')
        .upsert(rows, { onConflict: 'user_id,alert_id,listing_id', ignoreDuplicates: true });
      if (insertError) {
        console.error('[alerts] storing matches failed, their events stay pending:', insertError.message);
      } else {
        summary.matches += rows.length;
        done.push(...matched);
        candidates.push(...pageCandidates);
      }
    }
    summary.processed += (await markProcessed(supabase, done)).size;
  }

  const pushed = await pushMatches(supabase, candidates, localeByUser);
  summary.processed += pushed.processed;
  summary.pushes = pushed.pushes;
  return summary;
}
