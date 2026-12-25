import { NextResponse } from 'next/server';
import { normalizeAlertRow } from '@/lib/alerts/db';
import type { ConsumerCityKey } from '@/lib/geo/italian-cities';
import { listingConsumerCity } from '@/lib/listings/filters';
import type { ListingRow, VeniceZone } from '@/lib/listings/types';
import { requireAuth } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';

const MAX_LISTINGS = 20;
/** Up to five alerts can find the same listing. */
const MAX_ROWS = MAX_LISTINGS * 5;

export type MatchListItem = {
  listingId: string;
  title: string;
  title_en: string | null;
  title_zh: string | null;
  zone: VeniceZone | null;
  city: ConsumerCityKey | null;
  keyword: string | null;
  alertZone: VeniceZone | null;
  alertCity: ConsumerCityKey | null;
  createdAt: string;
};

type MatchRow = {
  listing_id: string;
  created_at: string;
  alerts: Record<string, unknown>;
  listings: ListingRow;
};

/**
 * D-114: recent unread matches for Settings list. `!inner` with row level security leaves out listings the person
 * can no longer open; unread-count does the same, so the badge never counts what the list does not show.
 */
export async function GET() {
  const user = await requireAuth();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('alert_matches')
    .select(
      'listing_id, created_at, alerts!inner(*), listings!inner(title, title_en, title_zh, zone, city, lat, lng)',
    )
    .eq('user_id', user.id)
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(MAX_ROWS);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const byListing = new Map<string, MatchListItem>();
  for (const row of (data ?? []) as unknown as MatchRow[]) {
    if (byListing.has(row.listing_id)) continue;
    const { listings: listing } = row;
    const alert = normalizeAlertRow(row.alerts);
    byListing.set(row.listing_id, {
      listingId: row.listing_id,
      title: listing.title,
      title_en: listing.title_en ?? null,
      title_zh: listing.title_zh ?? null,
      zone: listing.zone,
      city: listingConsumerCity(listing),
      keyword: alert.keyword,
      alertZone: alert.zone,
      alertCity: alert.city,
      createdAt: row.created_at,
    });
  }

  return NextResponse.json({ matches: [...byListing.values()].slice(0, MAX_LISTINGS) });
}
