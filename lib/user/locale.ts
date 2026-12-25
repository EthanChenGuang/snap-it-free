import type { SupabaseClient } from '@supabase/supabase-js';
import { selectForUsers } from '@/lib/supabase/select-for-users';
import type { VeniceZone } from '@/lib/listings/types';
import type { AppLanguage } from '@/lib/settings/preferences';
import { resolveListingTitle } from '@/lib/i18n/listing-fields';
import { getMessages, zoneLabel as zoneLabelFor } from '@/messages';

export const APP_LANGUAGES = ['zh', 'en', 'it'] as const;

export function isValidAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && (APP_LANGUAGES as readonly string[]).includes(value);
}

export function buildMatchPushContent(
  listing: {
    title: string;
    title_en?: string | null;
    title_zh?: string | null;
    zone: VeniceZone | null;
  },
  locale: AppLanguage,
): { title: string; body: string } {
  const messages = getMessages(locale);
  const zoneText = listing.zone
    ? zoneLabelFor(listing.zone, messages)
    : messages.settings.matches.zoneUnknown;

  return {
    title: resolveListingTitle(listing, locale),
    body: `${zoneText} · ${messages.settings.push.matchBodySuffix}`,
  };
}

/** One push for several matches: the newest listing, and how many there are. */
export function buildMatchSummaryPushContent(
  newest: Parameters<typeof resolveListingTitle>[0],
  count: number,
  locale: AppLanguage,
): { title: string; body: string } {
  return {
    title: resolveListingTitle(newest, locale),
    body: getMessages(locale).settings.matches.badgeLabel(count),
  };
}

export async function resolveUserLocale(
  supabase: SupabaseClient,
  userId: string,
): Promise<AppLanguage> {
  const { data, error } = await supabase
    .from('profiles')
    .select('language')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data?.language || !isValidAppLanguage(data.language)) {
    return 'zh';
  }

  return data.language;
}

/** Throws when the read fails: matching with the wrong language would lose matches for good. */
export async function loadUserLocales(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Map<string, AppLanguage>> {
  const localeByUser = new Map<string, AppLanguage>();
  const rows = await selectForUsers<{ user_id: string; language: unknown }>(userIds, (group) =>
    supabase.from('profiles').select('user_id, language').in('user_id', group),
  );

  for (const row of rows) {
    if (isValidAppLanguage(row.language)) {
      localeByUser.set(row.user_id, row.language);
    }
  }

  return localeByUser;
}

export async function syncUserLocale(
  supabase: SupabaseClient,
  userId: string,
  language: AppLanguage,
): Promise<{ error: string | null }> {
  const { error: profileError } = await supabase.from('profiles').upsert(
    {
      user_id: userId,
      language,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );

  if (profileError) {
    return { error: profileError.message };
  }

  const { error: pushError } = await supabase
    .from('push_subscriptions')
    .update({ locale: language })
    .eq('user_id', userId);

  if (pushError) {
    return { error: pushError.message };
  }

  return { error: null };
}
