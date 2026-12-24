import { createAnonClient } from '@/lib/supabase/anon';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { feedLookbackSinceIso, fetchPagedRows } from './feed-window';
import { getOwnerListingFromDb, getOwnerListingsFromDb } from './owner-db';
import type { ListingRow, OwnerListingRow } from './types';
import { isPaywallFlagEnabled } from '@/lib/paywall/gate';
import { fetchPaywallTeaser, teaserFromListings, type PaywallTeaser } from '@/lib/paywall/locked-preview';

const PUBLIC_LISTINGS = 'listings_public';
const BASE_LISTINGS = 'listings';

/** SSR feed payload cap — keeps RSC/hydration under dev chunk limits (D-28, 260805-ws8). */
export const FEED_SSR_LISTING_LIMIT = 24;

const ACTIVE_LISTING_COLUMNS =
  'id, source, title, title_en, title_zh, description, description_en, description_zh, photo_url, photo_urls, external_url, lat, lng, zone, city, region, category, category_en, category_zh, posted_at, expires_at, status, appeal_score';

export type GetActiveListingsOptions = {
  /** When set, caps rows returned (used by feed SSR to avoid oversized RSC payloads). */
  limit?: number;
};

/**
 * With the paywall on, listing reads carry the user's session so the RLS gate (048) sees the subscriber.
 * With it off they stay session-free, exactly as before.
 */
async function listingsReadClient() {
  return isPaywallFlagEnabled() ? createClient() : createAnonClient();
}

const OWNER_LISTING_COLUMNS =
  'id, source, title, photo_url, photo_urls, external_url, lat, lng, zone, posted_at, expires_at, status, owner_user_id, hidden_reason, description';

export async function getActiveListings(
  options: GetActiveListingsOptions = {},
): Promise<ListingRow[]> {
  if (!getSupabaseEnv()) {
    return [];
  }

  const supabase = await listingsReadClient();
  const since = feedLookbackSinceIso();

  if (options.limit != null) {
    const { data, error } = await supabase
      .from(PUBLIC_LISTINGS)
      .select(ACTIVE_LISTING_COLUMNS)
      .gte('posted_at', since)
      .order('posted_at', { ascending: false })
      .limit(options.limit);

    if (error) {
      console.error('[listings] getActiveListings failed:', error.message);
      return [];
    }

    return (data ?? []) as ListingRow[];
  }

  const { data, error } = await fetchPagedRows<ListingRow>(async (from, to) =>
    supabase
      .from(PUBLIC_LISTINGS)
      .select(ACTIVE_LISTING_COLUMNS)
      .gte('posted_at', since)
      .order('posted_at', { ascending: false })
      .range(from, to),
  );

  if (error) {
    console.error('[listings] getActiveListings failed:', error.message);
    return [];
  }

  return data;
}

/** Exact row count on listings_public — head-only, no row payload (D-28 view rules). */
export async function getActiveListingsCount(): Promise<number | null> {
  if (!getSupabaseEnv()) {
    return null;
  }

  const supabase = await listingsReadClient();
  const { count, error } = await supabase
    .from(PUBLIC_LISTINGS)
    .select('id', { count: 'exact', head: true })
    .gte('posted_at', feedLookbackSinceIso());

  if (error) {
    console.error('[listings] getActiveListingsCount failed:', error.message);
    return null;
  }

  return count ?? 0;
}

export async function getListingsByIds(ids: string[]): Promise<ListingRow[]> {
  if (!getSupabaseEnv() || ids.length === 0) {
    return [];
  }

  const supabase = await listingsReadClient();
  const { data, error } = await supabase
    .from(PUBLIC_LISTINGS)
    .select(ACTIVE_LISTING_COLUMNS)
    .in('id', ids)
    .order('posted_at', { ascending: false });

  if (error) {
    return [];
  }

  return (data ?? []) as ListingRow[];
}

export async function getListingById(id: string): Promise<ListingRow | null> {
  if (!getSupabaseEnv()) {
    return null;
  }

  const supabase = await listingsReadClient();
  const { data, error } = await supabase
    .from(PUBLIC_LISTINGS)
    .select(ACTIVE_LISTING_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    return null;
  }

  return (data as ListingRow | null) ?? null;
}

export async function getOwnerListingById(id: string): Promise<OwnerListingRow | null> {
  if (!getSupabaseEnv()) {
    return null;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data, error } = await supabase
    .from(BASE_LISTINGS)
    .select(OWNER_LISTING_COLUMNS)
    .eq('id', id)
    .eq('owner_user_id', user.id)
    .maybeSingle();

  if (!error && data) {
    return data as OwnerListingRow;
  }

  // PostgREST rejects current user JWTs; the listing was written via Postgres.
  return getOwnerListingFromDb(id, user.id);
}

export async function getOwnerListings(): Promise<OwnerListingRow[]> {
  if (!getSupabaseEnv()) {
    return [];
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return [];
  }

  const { data, error } = await supabase
    .from(BASE_LISTINGS)
    .select(OWNER_LISTING_COLUMNS)
    .eq('owner_user_id', user.id)
    .eq('source', 'ugc')
    .order('posted_at', { ascending: false });

  if (!error && data && data.length > 0) {
    return data as OwnerListingRow[];
  }

  return getOwnerListingsFromDb(user.id);
}

export async function getSimilarListings(
  current: Pick<ListingRow, 'id' | 'zone'>,
  limit = 3,
): Promise<ListingRow[]> {
  if (!getSupabaseEnv()) {
    return [];
  }

  const supabase = await listingsReadClient();
  const baseQuery = () =>
    supabase
      .from(PUBLIC_LISTINGS)
      .select(ACTIVE_LISTING_COLUMNS)
      .neq('id', current.id)
      .order('posted_at', { ascending: false })
      .limit(limit);

  if (current.zone) {
    const { data: zoneMatches, error: zoneError } = await baseQuery().eq('zone', current.zone);
    if (zoneError) {
      return [];
    }

    const zoneListings = (zoneMatches ?? []) as ListingRow[];
    if (zoneListings.length >= limit) {
      return zoneListings.slice(0, limit);
    }

    const remaining = limit - zoneListings.length;
    const excludeIds = [current.id, ...zoneListings.map((item) => item.id)];
    const { data: fallbackMatches, error: fallbackError } = await supabase
      .from(PUBLIC_LISTINGS)
      .select(ACTIVE_LISTING_COLUMNS)
      .not('id', 'in', `(${excludeIds.join(',')})`)
      .order('posted_at', { ascending: false })
      .limit(remaining);

    if (fallbackError) {
      return zoneListings;
    }

    return [...zoneListings, ...((fallbackMatches ?? []) as ListingRow[])];
  }

  const { data, error } = await baseQuery();
  if (error) {
    return [];
  }

  return (data ?? []) as ListingRow[];
}

export async function getListingForDetail(
  id: string,
): Promise<{ listing: ListingRow | OwnerListingRow; isOwnerView: boolean } | null> {
  const [ownerListing, publicListing] = await Promise.all([
    getOwnerListingById(id),
    getListingById(id),
  ]);

  if (ownerListing) {
    return { listing: ownerListing, isOwnerView: true };
  }

  if (publicListing) {
    return { listing: publicListing, isOwnerView: false };
  }

  return null;
}

/** Locked home teaser: the definer function when 048 is applied, otherwise the pre-048 rows (flag-off preview). */
export async function getLockedTeaser(): Promise<PaywallTeaser> {
  if (getSupabaseEnv()) {
    const teaser = await fetchPaywallTeaser(createAnonClient(), { since: feedLookbackSinceIso() });
    if (teaser) return teaser;
  }
  const [listings, count] = await Promise.all([
    getActiveListings({ limit: FEED_SSR_LISTING_LIMIT }),
    getActiveListingsCount(),
  ]);
  return teaserFromListings(listings, count);
}
