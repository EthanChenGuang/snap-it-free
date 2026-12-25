import type { ConsumerCityKey } from '@/lib/geo/italian-cities';
import { resolveAlertFields } from '@/lib/alerts/city-encoding';
import { listingConsumerCity } from '@/lib/listings/filters';
import type { ListingRow, VeniceZone } from '@/lib/listings/types';
import { resolveListingTitle } from '@/lib/i18n/listing-fields';
import type { AppLanguage } from '@/lib/settings/preferences';

export type AlertMatchInput = {
  keyword: string | null;
  zone: VeniceZone | null;
  city: ConsumerCityKey | null;
};

export type ListingMatchInput = Pick<ListingRow, 'title' | 'title_en' | 'title_zh' | 'zone' | 'city' | 'lat' | 'lng'>;

/** Lower case without accents, so "como" finds "Comò". */
function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Keyword substring + city or legacy zone; AND when multiple set. The keyword may be in the original title or
 * in the title shown in `language` (default Chinese, like the app), never in a translation the person does not see.
 */
export function alertMatchesListing(
  alert: AlertMatchInput,
  listing: ListingMatchInput,
  language: AppLanguage = 'zh',
): boolean {
  const resolved = resolveAlertFields({ keyword: alert.keyword, city: alert.city });

  const keyword = fold(resolved.keyword ?? '');
  // An accent or a dash alone would be in almost every title.
  const searchable = !resolved.keyword || /[\p{L}\p{N}]/u.test(keyword);
  const keywordOk =
    searchable &&
    (fold(listing.title).includes(keyword) || fold(resolveListingTitle(listing, language)).includes(keyword));

  let locationOk = true;
  if (resolved.city) {
    locationOk = listingConsumerCity(listing as ListingRow) === resolved.city;
  } else if (alert.zone) {
    locationOk = alert.zone === listing.zone;
  }

  return keywordOk && locationOk;
}
