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
/** An unusable answer is mostly the fault of the listing, so only a long row of them says something about the provider. */
const UNUSABLE_IN_A_ROW = 20;
/** The wait after "too many requests" when the provider names none; it grows with every further one. */
const RATE_LIMIT_PAUSE_MS = 5_000;
/** Asked to wait longer than this, or limited this often without a success in between, we give up on the provider. */
const MAX_RATE_LIMIT_PAUSE_MS = 20_000;
const RATE_LIMITS_IN_A_ROW = 3;
/** Requests for one listing that may end in "too many requests". */
const RATE_LIMITS_PER_LISTING = 3;
/** After this many failed runs for the same listing the automatic runs leave it alone. */
const MAX_FAILED_RUNS = 3;
/** Marks queue rows written here. Older rows count crawls without any provider instead. */
const FAILED_PREFIX = 'Not translated: ';

/** The same request would fail for every listing. */
const HOPELESS: ReadonlySet<TranslationFailure> = new Set([
  'no_key',
  'key_rejected',
  'no_credit',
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
  /** Waits until the provider takes another request. False when that would be after `deadline`, or never. */
  begin: (provider: TranslationProviderId, deadline: number) => Promise<boolean>;
  /** Must follow every `begin` that gave true. `unknown`: the request says nothing about the provider. */
  end: (
    provider: TranslationProviderId,
    outcome: { result: 'ok' | 'unknown' | TranslationFailure; startedAt: number; retryAfterMs?: number },
  ) => void;
};

type ProviderState = {
  dropped: boolean;
  failuresInARow: number;
  rateLimitsInARow: number;
  pausedAt: number;
  pausedUntil: number;
  active: number;
  maxActive: number;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Remembers which providers are worth asking. Share one per process or run. */
export function openTranslationProviders(): TranslationProviders {
  const configured: TranslationProviderId[] = [];
  if (process.env.GEMINI_API_KEY?.trim()) configured.push('gemini');
  if (process.env.OPENROUTER_API_KEY?.trim()) configured.push('openrouter');

  const newState = (): ProviderState => ({
    dropped: false,
    failuresInARow: 0,
    rateLimitsInARow: 0,
    pausedAt: -Infinity,
    pausedUntil: 0,
    active: 0,
    maxActive: Infinity,
  });
  const states: Record<TranslationProviderId, ProviderState> = { gemini: newState(), openrouter: newState() };

  return {
    configured,
    usable: (preferred) =>
      configured
        .filter((provider) => !states[provider].dropped)
        .sort((a, b) => Number(b === preferred) - Number(a === preferred)),

    begin: async (provider, deadline) => {
      const state = states[provider];
      while (!state.dropped) {
        const pause = state.pausedUntil - Date.now();
        if (pause <= 0 && state.active < state.maxActive) {
          state.active += 1;
          return true;
        }
        const wait = Math.max(pause, 50);
        if (Date.now() + wait + MIN_REQUEST_MS > deadline) return false;
        await sleep(wait);
      }
      return false;
    },

    end: (provider, { result, startedAt, retryAfterMs }) => {
      const state = states[provider];
      const wereActive = state.active;
      state.active -= 1;
      if (result === 'unknown') return;
      if (result === 'ok') {
        state.failuresInARow = 0;
        state.rateLimitsInARow = 0;
        return;
      }
      if (result === 'rate_limited') {
        // Requests that were under way together are refused together; that is one limit, not eight.
        if (startedAt <= state.pausedAt) return;
        state.rateLimitsInARow += 1;
        const pause = Math.max(retryAfterMs ?? RATE_LIMIT_PAUSE_MS * state.rateLimitsInARow, 1_000);
        if (state.rateLimitsInARow >= RATE_LIMITS_IN_A_ROW || pause > MAX_RATE_LIMIT_PAUSE_MS) {
          state.dropped = true;
          return;
        }
        state.pausedAt = Date.now();
        state.pausedUntil = state.pausedAt + pause;
        state.maxActive = Math.max(2, Math.floor(wereActive / 2));
        return;
      }
      state.failuresInARow += 1;
      const limit = result === 'unusable_answer' ? UNUSABLE_IN_A_ROW : FAILURES_IN_A_ROW;
      if (HOPELESS.has(result) || state.failuresInARow >= limit) state.dropped = true;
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

export type TranslationQueueEntry = { attempts: number; last_error: string | null; updated_at: string };

/** When an automatic run last failed for this listing (ms since epoch), or null. */
export function lastFailedAt(entry: TranslationQueueEntry | null | undefined): number | null {
  return entry?.last_error?.startsWith(FAILED_PREFIX) ? Date.parse(entry.updated_at) : null;
}

/** True when several runs failed for this listing while the provider answered others. */
export function isGivenUp(entry: TranslationQueueEntry | null | undefined): boolean {
  return lastFailedAt(entry) !== null && entry!.attempts >= MAX_FAILED_RUNS;
}

type FailedListing = { listingId: string; reasons: string[]; counts: boolean };

/**
 * Keeps a failed listing in the queue, so that later runs take it last. `counts` is false when the provider may have
 * been down: such a failure must not lead to giving the listing up.
 */
async function noteFailure(supabase: SupabaseClient, { listingId, reasons, counts }: FailedListing): Promise<void> {
  const { data } = await supabase
    .from('translation_queue')
    .select('attempts, last_error, updated_at')
    .eq('listing_id', listingId)
    .maybeSingle();
  const entry = data as TranslationQueueEntry | null;
  const before = lastFailedAt(entry) === null ? 0 : entry!.attempts;
  const { error } = await supabase.from('translation_queue').upsert(
    {
      listing_id: listingId,
      status: 'failed',
      attempts: before + (counts ? 1 : 0),
      last_error: `${FAILED_PREFIX}${reasons.join(', ')}`,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'listing_id' },
  );
  if (error) console.warn('[translate] queue row not written:', error.message);
}

/** The database refused these values (SQLSTATE class 22 or 23, or a body PostgREST cannot read), not the connection. */
function isRefusedData(error: { code?: string }): boolean {
  return /^2[23]/.test(error.code ?? '') || error.code === 'PGRST102';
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
  const worked = new Set<TranslationProviderId>();
  const failedListings: { listingId: string; failures: { provider: TranslationProviderId; failure: TranslationFailure }[] }[] = [];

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
    const failures: { provider: TranslationProviderId; failure: TranslationFailure; cutShort?: boolean }[] = [];
    const noteReason = (provider: TranslationProviderId, failure: TranslationFailure) => {
      const reason = `${provider} ${failure}`;
      summary.reasons[reason] = (summary.reasons[reason] ?? 0) + 1;
    };
    try {
      for (const provider of providers.usable(preferred)) {
        const attempt = await ask(provider, item, noteReason);
        if (!attempt) continue;
        const { result, failure = 'provider_error', cutShort } = attempt;
        if (!result) {
          charged ||= MAYBE_CHARGED.has(failure);
          failures.push({ provider, failure, cutShort });
          continue;
        }

        charged = true;
        worked.add(provider);
        summary.costUsd += result.usage.costUsd;
        if (!result.usage.priceKnown) summary.unpriced += 1;
        const { title_en, title_zh, description_en, description_zh, category_en, category_zh } = result.translations;
        const { error } = await supabase
          .from('listings')
          .update({ title_en, title_zh, description_en, description_zh, category_en, category_zh })
          .eq('id', item.listingId);
        await recordTranslationSuccess(supabase, item.listingId, result, options.logSource);
        if (error && isRefusedData(error)) {
          noteReason(provider, 'unusable_answer');
          failures.push({ provider, failure: 'unusable_answer' });
          continue;
        }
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

      if (failures.length === 0) {
        // Nobody could be asked in time.
        summary.stopped ??= providers.usable(preferred).length === 0 ? 'no_provider' : 'time';
        return;
      }
      summary.failed += 1;
      // A wrong key, a limit or our own deadline is not about this listing.
      const own = failures.filter(({ failure, cutShort }) => !HOPELESS.has(failure) && failure !== 'rate_limited' && !cutShort);
      if (own.length > 0) failedListings.push({ listingId: item.listingId, failures: own });
    } finally {
      if (!charged) slots.giveBack();
    }
  };

  /** Asks one provider, again after a pause when it is limiting us. Null when it could not be asked. */
  async function ask(
    provider: TranslationProviderId,
    item: TranslationItem,
    noteReason: (provider: TranslationProviderId, failure: TranslationFailure) => void,
  ) {
    let last: (Awaited<ReturnType<typeof translateWithProvider>> & { cutShort: boolean }) | null = null;
    for (let tries = 0; tries < RATE_LIMITS_PER_LISTING; tries += 1) {
      if (!(await providers.begin(provider, deadline))) return last;
      const startedAt = Date.now();
      const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, timeLeft());
      const outcome = await translateWithProvider(
        provider,
        { title: item.title, description: item.description, category: categoryLabel(item.category) },
        {
          geminiApiKey: process.env.GEMINI_API_KEY?.trim(),
          openRouterApiKey: process.env.OPENROUTER_API_KEY?.trim(),
          fetchFn: options.fetchFn,
          timeoutMs,
        },
      );
      const failure = outcome.failure ?? 'provider_error';
      // A request cut short by our own deadline says nothing about the provider.
      const cutShort = !outcome.result && failure === 'timeout' && timeoutMs < REQUEST_TIMEOUT_MS;
      providers.end(provider, {
        result: outcome.result ? 'ok' : cutShort ? 'unknown' : failure,
        startedAt,
        retryAfterMs: outcome.retryAfterMs,
      });
      last = { ...outcome, cutShort };
      if (outcome.result) return last;
      noteReason(provider, failure);
      if (failure !== 'rate_limited') return last;
    }
    return last;
  }

  try {
    await runWithConcurrencyLimit(wanted, options.concurrency ?? TRANSLATION_CONCURRENCY, translateOne);
  } finally {
    await slots.settle();
  }
  // Only now is it known whether a provider that failed here worked for others.
  await runWithConcurrencyLimit(failedListings, TRANSLATION_CONCURRENCY, ({ listingId, failures }) =>
    noteFailure(supabase, {
      listingId,
      reasons: failures.map(({ provider, failure }) => `${provider} ${failure}`),
      counts: failures.some(({ provider, failure }) => failure === 'unusable_answer' || worked.has(provider)),
    }),
  );
  return summary;
}
