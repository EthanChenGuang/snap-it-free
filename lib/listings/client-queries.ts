import { isPaywallFlagEnabled } from '@/lib/paywall/gate';
import { createAnonClient } from '@/lib/supabase/anon';
import { createClient } from '@/lib/supabase/client';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { FEED_PAGE_SIZE, feedLookbackSinceIso, fetchAllRowsNewestFirst } from './feed-window';
import type { ListingRow } from './types';

const PUBLIC_LISTINGS = 'listings_public';

const ACTIVE_LISTING_COLUMNS =
  'id, source, title, title_en, title_zh, description, description_en, description_zh, photo_url, photo_urls, external_url, lat, lng, zone, city, region, category, category_en, category_zh, posted_at, expires_at, status, appeal_score';

/** Paywall on: the browser session's JWT lets the RLS gate (044) see the subscriber. Off: session-free as before. */
function listingsReadClient() {
  return isPaywallFlagEnabled() ? createClient() : createAnonClient();
}

export async function fetchActiveListingsClient(): Promise<ListingRow[]> {
  if (!getSupabaseEnv()) {
    return [];
  }

  const supabase = listingsReadClient();
  const since = feedLookbackSinceIso();
  const { data, error } = await fetchAllRowsNewestFirst<ListingRow>(async ({ after, upTo }) => {
    let query = supabase.from(PUBLIC_LISTINGS).select(ACTIVE_LISTING_COLUMNS).gte('posted_at', since);
    if (after) query = query.gt('id', after);
    if (upTo) query = query.lte('id', upTo);
    return query.order('id', { ascending: true }).limit(FEED_PAGE_SIZE);
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function fetchListingsByIdsClient(ids: string[]): Promise<ListingRow[]> {
  if (!getSupabaseEnv() || ids.length === 0) {
    return [];
  }

  const supabase = listingsReadClient();
  const { data, error } = await supabase
    .from(PUBLIC_LISTINGS)
    .select(ACTIVE_LISTING_COLUMNS)
    .in('id', ids)
    .order('posted_at', { ascending: false });

  if (error) {
    throw error;
  }

  return (data ?? []) as ListingRow[];
}
