import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isGivenUp,
  lastFailedAt,
  loadTranslationSettings,
  openTranslationProviders,
  translateListings,
  type TranslationItem,
  type TranslationQueueEntry,
  type TranslationSummary,
} from '@/lib/admin/translation-batch';
import type { TranslationProviderId } from '@/lib/admin/translate';

/** Times count from the start of the cron, which may run 300 s; matching and pushes need up to about 60 s between. */
const EVENTS_UNTIL_MS = 120_000;
const CATCH_UP_UNTIL_MS = 240_000;
const CATCH_UP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
/** Kept free by the morning catch-up for the listings that arrive before the evening run (about 60 on a usual day). */
const EVENING_SLOTS = 150;
/** The hosted API returns at most 1000 rows per request; the daily cap is lower. */
const MAX_ROWS = 1000;

const LISTING_FIELDS = 'id, source, title, description, category, translation_queue(attempts, last_error, updated_at)';
const UNTRANSLATED = 'title_zh.is.null,title_en.is.null';

type UntranslatedListing = {
  id: string;
  source: string;
  title: string;
  description: string | null;
  category: string | null;
  translation_queue: TranslationQueueEntry | TranslationQueueEntry[] | null;
};

type PhaseReport = TranslationSummary | { error: string };

export type AutoTranslateReport = {
  /** The switch in the admin settings; null when it could not be read. */
  enabled: boolean | null;
  /** Providers this deployment has a key for. A key can still be wrong: see `reasons` of the phases. */
  keys: TranslationProviderId[];
  events: PhaseReport | null;
  catchUp: PhaseReport | null;
};

/**
 * Keeps the order, but takes listings that failed before last, the longest untouched first. Those that failed in this
 * run wait for the next one.
 */
function toItems(listings: UntranslatedListing[], startedAt: number): TranslationItem[] {
  return listings
    .map((listing) => {
      const { translation_queue: queue } = listing;
      const entry = Array.isArray(queue) ? queue[0] : queue;
      return { ...listing, failedAt: lastFailedAt(entry) ?? 0, givenUp: isGivenUp(entry) };
    })
    .filter(({ failedAt, givenUp }) => !givenUp && failedAt < startedAt)
    .sort((a, b) => a.failedAt - b.failedAt)
    .map(({ id, source, title, description, category }) => ({ listingId: id, source, title, description, category }));
}

/**
 * Translation of crawled listings around one matching run: `beforeMatching` for the listings of pending events, then
 * `catchUp` for the newest others. Problems end up in the report and never stop the alerts.
 */
export async function openAutoTranslation(supabase: SupabaseClient, startedAt: number) {
  const settings = await loadTranslationSettings(supabase);
  const providers = openTranslationProviders();
  const report: AutoTranslateReport = {
    enabled: settings?.autoTranslate ?? null,
    keys: providers.configured,
    events: null,
    catchUp: null,
  };

  async function phase(
    read: () => Promise<UntranslatedListing[]>,
    options: { logSource: 'ingest' | 'backfill'; deadline: number; keepFree?: number },
  ): Promise<PhaseReport | null> {
    if (!settings?.autoTranslate) return null;
    try {
      return await translateListings(supabase, toItems(await read(), startedAt), {
        preferred: settings.provider,
        providers,
        ...options,
      });
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'failed' };
    }
  }

  return {
    report,
    /** Unless translation is switched off, a listing may still get its translation in a later run. */
    waitForTranslation: report.enabled !== false,

    async beforeMatching(): Promise<void> {
      report.events = await phase(
        async () => {
          const { data, error } = await supabase
            .from('listing_events')
            .select(`id, listings!inner(${LISTING_FIELDS})`)
            .eq('status', 'pending')
            .neq('listings.source', 'ugc')
            .eq('listings.status', 'active')
            .gt('listings.expires_at', new Date().toISOString())
            .or(UNTRANSLATED, { referencedTable: 'listings' })
            .order('created_at', { ascending: true })
            .limit(MAX_ROWS);
          if (error) throw new Error(error.message);
          return (data as unknown as { listings: UntranslatedListing }[]).map((event) => event.listings);
        },
        { logSource: 'ingest', deadline: startedAt + EVENTS_UNTIL_MS },
      );
    },

    async catchUp(): Promise<void> {
      report.catchUp = await phase(
        async () => {
          const { data, error } = await supabase
            .from('listings')
            .select(LISTING_FIELDS)
            .neq('source', 'ugc')
            .eq('status', 'active')
            .gt('expires_at', new Date().toISOString())
            .gte('posted_at', new Date(Date.now() - CATCH_UP_WINDOW_MS).toISOString())
            .or(UNTRANSLATED)
            .order('posted_at', { ascending: false })
            .limit(MAX_ROWS);
          if (error) throw new Error(error.message);
          return data as unknown as UntranslatedListing[];
        },
        {
          logSource: 'backfill',
          deadline: startedAt + CATCH_UP_UNTIL_MS,
          // The counter starts again at midnight UTC, so only the morning run has a later one to think of.
          keepFree: new Date().getUTCHours() < 12 ? EVENING_SLOTS : 0,
        },
      );
    },
  };
}
