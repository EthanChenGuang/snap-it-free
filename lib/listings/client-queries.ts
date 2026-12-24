import { isPaywallFlagEnabled } from '@/lib/paywall/gate';
import { createAnonClient } from '@/lib/supabase/anon';
import { createClient } from '@/lib/supabase/client';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { FEED_PAGE_SIZE, feedLookbackSinceIso, fetchAllRowsNewestFirst } from './feed-window';
import { createPageReader } from './page-retry';
import type { ListingRow } from './types';

const PUBLIC_LISTINGS = 'listings_public';

const ACTIVE_LISTING_COLUMNS =
  'id, source, title, title_en, title_zh, description, description_en, description_zh, photo_url, photo_urls, external_url, lat, lng, zone, city, region, category, category_en, category_zh, posted_at, expires_at, status, appeal_score';

/** Paywall on: the browser session's JWT lets the RLS gate (048) see the subscriber. Off: session-free as before. */
function listingsReadClient() {
  return isPaywallFlagEnabled() ? createClient() : createAnonClient();
}

/**
 * Downloads the complete feed, newest first. Rejects if any page is lost for good, and stops all its requests
 * and timers when `signal` aborts.
 */
export async function fetchActiveListingsClient(signal?: AbortSignal): Promise<ListingRow[]> {
  if (!getSupabaseEnv()) {
    return [];
  }

  const supabase = listingsReadClient();
  const since = feedLookbackSinceIso();
  const readPage = createPageReader<ListingRow>(async ({ after, upTo }, pageSignal) => {
    let query = supabase.from(PUBLIC_LISTINGS).select(ACTIVE_LISTING_COLUMNS).gte('posted_at', since);
    if (after) query = query.gt('id', after);
    if (upTo) query = query.lte('id', upTo);
    // supabase-js would otherwise repeat each request up to 3 times itself, on top of the page reader's retries.
    return query.order('id', { ascending: true }).limit(FEED_PAGE_SIZE).abortSignal(pageSignal).retry(false);
  }, signal);
  const { data, error } = await fetchAllRowsNewestFirst<ListingRow>(readPage);

  if (error) {
    throw error;
  }

  return data;
}

export async function fetchListingsByIdsClient(ids: string[], signal?: AbortSignal): Promise<ListingRow[]> {
  if (!getSupabaseEnv() || ids.length === 0) {
    return [];
  }

  const supabase = listingsReadClient();
  const query = supabase
    .from(PUBLIC_LISTINGS)
    .select(ACTIVE_LISTING_COLUMNS)
    .in('id', ids)
    .order('posted_at', { ascending: false });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);

  if (error) {
    throw error;
  }

  return (data ?? []) as ListingRow[];
}
