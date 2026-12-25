import type { SupabaseClient } from '@supabase/supabase-js';

export function checkTranslationCap(
  translationsToday: number,
  dailyCap: number,
): { pauseTranslate: boolean; scrapeAllowed: boolean } {
  const atCap = translationsToday >= dailyCap;
  return {
    pauseTranslate: atCap,
    scrapeAllowed: true,
  };
}

export type TranslationUsageResult = {
  allowed: boolean;
  pausedAutoTranslate: boolean;
};

type GlobalConfigUsageRow = {
  translations_today: number;
  translations_reset_date: string;
  daily_translation_cap: number;
};

const CHANGE_ATTEMPTS = 10;

function utcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Changes today's counter by what `delta` returns and gives back the change made, or null when the database fails.
 * The write only applies to the value that was read, so the scraper, the site and an operator can count at the
 * same time without losing each other's translations. A new UTC day starts at zero (D-43).
 */
async function changeCounter(
  supabase: SupabaseClient,
  delta: (used: number, cap: number, today: string) => number,
): Promise<{ change: number; today: string } | null> {
  for (let attempt = 0; attempt < CHANGE_ATTEMPTS; attempt += 1) {
    const { data, error } = await supabase
      .from('scraper_global_config')
      .select('translations_today, translations_reset_date, daily_translation_cap')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data) return null;

    const row = data as GlobalConfigUsageRow;
    const today = utcDateString();
    const used = row.translations_reset_date < today ? 0 : row.translations_today;
    const change = delta(used, row.daily_translation_cap, today);
    if (change === 0) return { change, today };

    const { data: written, error: writeError } = await supabase
      .from('scraper_global_config')
      .update({
        translations_today: used + change,
        translations_reset_date: today,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .eq('translations_today', row.translations_today)
      .eq('translations_reset_date', row.translations_reset_date)
      .select('id');
    if (writeError) return null;
    if (written?.length) return { change, today };
  }
  return null;
}

/** Counts one translation if the cap allows it. */
export async function checkAndIncrementUsage(
  supabase: SupabaseClient,
): Promise<TranslationUsageResult> {
  const counted = await changeCounter(supabase, (used, cap) =>
    checkTranslationCap(used, cap).pauseTranslate ? 0 : 1,
  );
  const allowed = counted?.change === 1;
  return { allowed, pausedAutoTranslate: !allowed };
}

/** Slots taken from the counter at a time. A process that dies loses at most this many for the day. */
const BLOCK_SIZE = 20;

export type TranslationSlots = {
  /** One slot, unless the cap (less `keepFree`) is reached or the counter cannot be read. */
  take: () => Promise<'taken' | 'cap' | 'unavailable'>;
  /** The slot was not used: no provider worked on the text. */
  giveBack: () => void;
  /** Returns everything not used to the counter. Call it at the end, also after an error. */
  settle: () => Promise<void>;
};

/** Slots under the daily cap for a batch with parallel requests. */
export function openTranslationSlots(supabase: SupabaseClient, keepFree = 0): TranslationSlots {
  let free = 0;
  let countedOn = '';
  let last: Promise<unknown> = Promise.resolve();

  const takeNext = async (): Promise<'taken' | 'cap' | 'unavailable'> => {
    if (free === 0) {
      const counted = await changeCounter(supabase, (used, cap) =>
        Math.min(BLOCK_SIZE, Math.max(0, cap - keepFree - used)),
      );
      if (!counted) return 'unavailable';
      if (counted.change === 0) return 'cap';
      free += counted.change;
      countedOn = counted.today;
    }
    free -= 1;
    return 'taken';
  };

  return {
    take: () => {
      const next = last.then(takeNext);
      last = next.catch(() => undefined);
      return next;
    },
    giveBack: () => {
      free += 1;
    },
    settle: async () => {
      if (free === 0) return;
      const unused = free;
      free = 0;
      // After midnight UTC the counter belongs to another day, which these slots were never part of.
      const returned = await changeCounter(supabase, (used, _cap, today) =>
        today === countedOn ? -Math.min(unused, used) : 0,
      );
      if (!returned) console.warn(`[translate] ${unused} unused slots could not be returned to the daily counter`);
    },
  };
}
