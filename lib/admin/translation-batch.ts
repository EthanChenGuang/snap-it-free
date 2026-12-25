import type { SupabaseClient } from '@supabase/supabase-js';
import { runWithConcurrencyLimit } from './concurrency';
import { SUBITO_REGALO_CATALOG } from './subito-regalo-catalog';
import { translateWithProvider, type TranslationFailure, type TranslationProviderId } from './translate';
import { openTranslationSlots } from './translation-cap';
import { recordTranslationSuccess } from './translation-usage-log';

/**
 * Automatic translation of crawled listings under the daily cap. Used by the site's cron and by the scraper worker,
 * so imports stay relative and free of Next.js.
 */

export const TRANSLATION_CONCURRENCY = 8;
/** A long description in two languages takes a slow model more than the 8 s of the admin page. */
const REQUEST_TIMEOUT_MS = 20_000;
/** No request starts with less time than this before the deadline. */
const MIN_REQUEST_MS = 5_000;
/** This many failures in a row mean the provider is down, whatever the single reasons are. */
const FAILURES_IN_A_ROW = 8;
/** After this many unusable answers for the same listing the automatic runs leave it alone. */
const MAX_UNUSABLE_ANSWERS = 3;
/** Marks queue rows that count unusable answers. Older rows count crawls without any provider instead. */
const UNUSABLE_PREFIX = 'Unusable translation: ';

/** The same request would fail for every listing. */
const HOPELESS: ReadonlySet<TranslationFailure> = new Set([
  'no_key',
  'key_rejected',
  'no_credit',
  'rate_limited',
  'model_unavailable',
]);
/** The provider may have worked, and charged, for these; they stay counted under the daily cap. */
const MAYBE_CHARGED: ReadonlySet<TranslationFailure> = new Set(['unusable_answer', 'timeout', 'network']);

export type TranslationItem = {
  listingId: string;
  source: string;
  title: string;
  description?: string | null;
  category?: string | null;
};

export type TranslationSummary = {
  wanted: number;
  translated: number;
  /** Listings a provider was asked about without success. Those never tried are `wanted - translated - failed`. */
  failed: number;
  /** Requests without a translation, by provider and reason. A listing the second provider translated counts here too. */
  reasons: Record<string, number>;
  /** Why the run ended before every listing was tried. */
  stopped: 'no_provider' | 'cap' | 'counter_unavailable' | 'database' | 'time' | null;
  costUsd: number;
  /** Translations whose part of `costUsd` is only an upper estimate, because the price of the model is unknown. */
  unpriced: number;
};

export type TranslationProviders = {
  /** Providers with a key, names only. */
  configured: TranslationProviderId[];
  usable: (preferred: TranslationProviderId) => TranslationProviderId[];
  succeeded: (provider: TranslationProviderId) => void;
  failed: (provider: TranslationProviderId, failure: TranslationFailure) => void;
};

/** Remembers which providers are worth asking. Share one per process or run. */
export function openTranslationProviders(): TranslationProviders {
  const configured: TranslationProviderId[] = [];
  if (process.env.GEMINI_API_KEY?.trim()) configured.push('gemini');
  if (process.env.OPENROUTER_API_KEY?.trim()) configured.push('openrouter');

  const dropped = new Set<TranslationProviderId>();
  const inARow = new Map<TranslationProviderId, number>();
  return {
    configured,
    usable: (preferred) =>
      configured
        .filter((provider) => !dropped.has(provider))
        .sort((a, b) => Number(b === preferred) - Number(a === preferred)),
    succeeded: (provider) => {
      inARow.set(provider, 0);
    },
    failed: (provider, failure) => {
      const count = (inARow.get(provider) ?? 0) + 1;
      inARow.set(provider, count);
      if (HOPELESS.has(failure) || count >= FAILURES_IN_A_ROW) dropped.add(provider);
    },
  };
}

export type TranslationSettings = { autoTranslate: boolean; provider: TranslationProviderId };

/** Null when the settings cannot be read. */
export async function loadTranslationSettings(supabase: SupabaseClient): Promise<TranslationSettings | null> {
  const { data, error } = await supabase
    .from('scraper_global_config')
    .select('auto_translate, translation_provider')
    .eq('id', 1)
    .maybeSingle();
  if (error || !data) return null;
  return {
    autoTranslate: Boolean(data.auto_translate),
    provider: data.translation_provider === 'openrouter' ? 'openrouter' : 'gemini',
  };
}

export type TranslationQueueEntry = { attempts: number; last_error: string | null };

/** True when the providers repeatedly gave no usable answer for this listing. */
export function isGivenUp(entry: TranslationQueueEntry | null | undefined): boolean {
  return Boolean(entry?.last_error?.startsWith(UNUSABLE_PREFIX) && entry.attempts >= MAX_UNUSABLE_ANSWERS);
}

/** Only failures that belong to the listing itself go to the queue; an outage would fill it with every listing. */
async function noteUnusableAnswer(supabase: SupabaseClient, listingId: string, reasons: string[]): Promise<void> {
  const { data } = await supabase
    .from('translation_queue')
    .select('attempts, last_error')
    .eq('listing_id', listingId)
    .maybeSingle();
  const entry = data as TranslationQueueEntry | null;
  const before = entry?.last_error?.startsWith(UNUSABLE_PREFIX) ? entry.attempts : 0;
  const { error } = await supabase.from('translation_queue').upsert(
    {
      listing_id: listingId,
      status: 'failed',
      attempts: before + 1,
      last_error: `${UNUSABLE_PREFIX}${reasons.join(', ')}`,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'listing_id' },
  );
  if (error) console.warn('[translate] queue row not written:', error.message);
}

function categoryLabel(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return SUBITO_REGALO_CATALOG.find((item) => item.slug === slug)?.labelIt ?? slug;
}

/** Translates in the given order until done, out of slots, out of providers or out of time. */
export async function translateListings(
  supabase: SupabaseClient,
  items: TranslationItem[],
  options: {
    preferred: TranslationProviderId;
    providers: TranslationProviders;
    logSource: 'ingest' | 'backfill';
    /** Every request is over by then (ms since epoch). */
    deadline?: number;
    /** Slots of today to leave for others. */
    keepFree?: number;
    concurrency?: number;
    fetchFn?: typeof fetch;
  },
): Promise<TranslationSummary> {
  const { preferred, providers } = options;
  const deadline = options.deadline ?? Infinity;
  // The privacy page says which user text goes to an AI service; translating posts is not on that list.
  const wanted = items.filter((item) => item.source !== 'ugc');
  const summary: TranslationSummary = {
    wanted: wanted.length,
    translated: 0,
    failed: 0,
    reasons: {},
    stopped: null,
    costUsd: 0,
    unpriced: 0,
  };
  const slots = openTranslationSlots(supabase, options.keepFree);
  const timeLeft = () => deadline - Date.now();

  const translateOne = async (item: TranslationItem): Promise<void> => {
    if (summary.stopped) return;
    if (timeLeft() < MIN_REQUEST_MS) {
      summary.stopped = 'time';
      return;
    }
    if (providers.usable(preferred).length === 0) {
      summary.stopped = 'no_provider';
      return;
    }
    const slot = await slots.take();
    if (slot !== 'taken') {
      summary.stopped ??= slot === 'cap' ? 'cap' : 'counter_unavailable';
      return;
    }

    let charged = false;
    const failures: { provider: TranslationProviderId; failure: TranslationFailure }[] = [];
    try {
      for (const provider of providers.usable(preferred)) {
        // Time may have passed since the first provider was asked, or another request may have dropped this one.
        if (timeLeft() < MIN_REQUEST_MS) {
          summary.stopped ??= 'time';
          break;
        }
        if (!providers.usable(preferred).includes(provider)) continue;

        const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, timeLeft());
        const { result, failure = 'provider_error' } = await translateWithProvider(
          provider,
          { title: item.title, description: item.description, category: categoryLabel(item.category) },
          {
            geminiApiKey: process.env.GEMINI_API_KEY?.trim(),
            openRouterApiKey: process.env.OPENROUTER_API_KEY?.trim(),
            fetchFn: options.fetchFn,
            timeoutMs,
          },
        );

        if (!result) {
          charged ||= MAYBE_CHARGED.has(failure);
          failures.push({ provider, failure });
          const reason = `${provider} ${failure}`;
          summary.reasons[reason] = (summary.reasons[reason] ?? 0) + 1;
          // A request cut short by our own deadline says nothing about the provider.
          if (failure !== 'timeout' || timeoutMs === REQUEST_TIMEOUT_MS) providers.failed(provider, failure);
          continue;
        }

        charged = true;
        providers.succeeded(provider);
        summary.costUsd += result.usage.costUsd;
        if (!result.usage.priceKnown) summary.unpriced += 1;
        const { title_en, title_zh, description_en, description_zh, category_en, category_zh } = result.translations;
        const { error } = await supabase
          .from('listings')
          .update({ title_en, title_zh, description_en, description_zh, category_en, category_zh })
          .eq('id', item.listingId);
        await recordTranslationSuccess(supabase, item.listingId, result, options.logSource);
        if (error) {
          // Paid for and lost. Going on would pay for the next ones as well.
          console.error('[translate] saving a translation failed:', error.message);
          summary.failed += 1;
          summary.stopped = 'database';
          return;
        }
        summary.translated += 1;
        await supabase.from('translation_queue').delete().eq('listing_id', item.listingId);
        return;
      }

      if (failures.length === 0) return;
      summary.failed += 1;
      if (failures.some(({ failure }) => failure === 'unusable_answer')) {
        await noteUnusableAnswer(supabase, item.listingId, failures.map((f) => `${f.provider} ${f.failure}`));
      }
    } finally {
      if (!charged) slots.giveBack();
    }
  };

  try {
    await runWithConcurrencyLimit(wanted, options.concurrency ?? TRANSLATION_CONCURRENCY, translateOne);
  } finally {
    await slots.settle();
  }
  return summary;
}
