import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { marketingChoiceMode } from '@/lib/marketing/choice';
import { MARKETING_CONSENT_IS_DRAFT, MARKETING_CONSENT_TEXT_VERSION } from '@/lib/marketing/consent-text';
import { isMissingRelationError } from '@/lib/supabase/rest-error';
import { withRestRetry } from '@/lib/supabase/rest-retry';
import { APP_LANGUAGES } from '@/lib/user/locale';

/**
 * Marketing email consent (.planning/quick/261224-onboarding-funnel/PLAN.md, section 6): the latest row of
 * `marketing_consent_events` is the current choice, and no row means no. Server only: just the service role
 * reaches the table, so the caller must pass a user id taken from the session.
 */

/** `unsubscribe` is missing on purpose: it belongs to the future link in the emails, not to a signed-in screen. */
export const MarketingConsentChoiceSchema = z.strictObject({
  granted: z.boolean(),
  /** The language the wording was shown in. */
  language: z.enum(APP_LANGUAGES),
  source: z.enum(['onboarding', 'settings']),
  /** Who the page thinks is signed in. The route refuses the choice when that is somebody else by now. */
  userId: z.string(),
  /** The version of the wording on the page, which may be older than the running code. Needed for a yes. */
  textVersion: z.string().optional(),
});
export type MarketingConsentChoice = z.infer<typeof MarketingConsentChoiceSchema>;

/** `unchanged`: the same choice was already on record. `limited`: agreed ten times within a day. */
export type MarketingConsentResult =
  | 'recorded'
  | 'unchanged'
  | 'limited'
  | 'not_production'
  | 'switched_off'
  | 'draft_wording'
  | 'old_wording'
  | 'not_ready'
  | 'failed';

/** The current choice, or null while migration 049 is not applied. Throws when the read fails: that is not a no. */
export async function readMarketingConsent(service: SupabaseClient, userId: string): Promise<boolean | null> {
  const { data, error } = await withRestRetry(() =>
    service
      .from('marketing_consent_events')
      .select('granted')
      .eq('user_id', userId)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (isMissingRelationError(error?.code)) return null;
  if (error) throw new Error(error.message);
  return data?.granted === true;
}

/**
 * Records the choice. The database adds a row only when it differs from the current one.
 * Previews share the production database, so anything but a production deployment returns before opening it.
 */
export async function recordMarketingConsent(
  openService: () => SupabaseClient,
  userId: string,
  { granted, language, source, textVersion }: MarketingConsentChoice,
): Promise<MarketingConsentResult> {
  if (process.env.VERCEL_ENV !== 'production') return 'not_production';
  // Withdrawing works whatever the flag says.
  if (granted && marketingChoiceMode() !== 'on') return 'switched_off';
  // A yes to words nobody approved proves nothing. Withdrawing always works.
  if (granted && MARKETING_CONSENT_IS_DRAFT) return 'draft_wording';
  // The record must name the words the person saw.
  if (granted && textVersion !== MARKETING_CONSENT_TEXT_VERSION) return 'old_wording';
  try {
    const { data, error } = await withRestRetry(() =>
      openService().rpc('set_marketing_consent', {
        p_user_id: userId,
        p_granted: granted,
        p_text_version: MARKETING_CONSENT_TEXT_VERSION,
        p_language: language,
        p_source: source,
      }),
    );
    if (error) console.error('[marketing-consent] write failed:', error.message);
    if (isMissingRelationError(error?.code)) return 'not_ready';
    return data === 'recorded' || data === 'unchanged' || data === 'limited' ? data : 'failed';
  } catch (error) {
    console.error('[marketing-consent] write failed:', error instanceof Error ? error.message : 'unknown error');
    return 'failed';
  }
}
