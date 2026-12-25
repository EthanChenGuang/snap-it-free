import type { SupabaseClient } from '@supabase/supabase-js';
import {
  loadTranslationSettings,
  openTranslationProviders,
  translateListings,
  type TranslationItem,
  type TranslationProviders,
} from '../../../lib/admin/translation-batch.js';

export type TranslationWorkItem = TranslationItem;

export const DEFAULT_TRANSLATE_CONCURRENCY = 4;

/** Shared by all batches of the process, so a provider without credit is not asked again for every page. */
let processProviders: TranslationProviders | null = null;

/**
 * Post-persist translation dispatch (D-24, D-27). Listing persist is never rolled back. The usual worker has no
 * translation key: it writes nothing then, and the site translates (app/api/cron/match-alerts).
 */
export async function translateBatch(
  supabase: SupabaseClient,
  items: TranslationWorkItem[],
  concurrency: number = DEFAULT_TRANSLATE_CONCURRENCY,
  providers?: TranslationProviders,
): Promise<void> {
  if (items.length === 0) return;

  if (!providers) {
    if (!processProviders) {
      processProviders = openTranslationProviders();
      if (processProviders.configured.length === 0) {
        console.log('[translate] no translation key in this worker; the site translates new listings');
      }
    }
    providers = processProviders;
  }
  if (providers.configured.length === 0) return;

  const settings = await loadTranslationSettings(supabase);
  if (!settings?.autoTranslate) return;

  const summary = await translateListings(supabase, items, {
    preferred: settings.provider,
    providers,
    logSource: 'ingest',
    concurrency,
  });
  if (summary.failed > 0 || summary.stopped) console.warn('[translate]', JSON.stringify(summary));
}
