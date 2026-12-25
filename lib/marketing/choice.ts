import { fetchWithLimit } from '@/lib/fetch-with-limit';
import type { MarketingConsentChoice } from '@/lib/marketing/consent';
import { MARKETING_CONSENT_TEXT_VERSION } from '@/lib/marketing/consent-text';

/**
 * Everything visible about marketing emails, and every request about them. `withdraw` is for switching off after
 * people have agreed: nobody is asked any more, and those who agreed keep the switch in Settings.
 */
export type MarketingChoiceMode = 'on' | 'withdraw' | 'off';

// Read as a literal so Next.js inlines it at build time.
export function marketingChoiceMode(
  value: string | undefined = process.env.NEXT_PUBLIC_MARKETING_CHOICE_ENABLED,
): MarketingChoiceMode {
  if (value === 'true') return 'on';
  return value === 'withdraw' ? 'withdraw' : 'off';
}

const ENDPOINT = '/api/user/marketing-consent';

/** `unavailable`: nothing can be recorded here, so nothing is offered. `unknown`: it could not be read. */
export type StoredMarketingChoice = 'yes' | 'no' | 'unavailable' | 'unknown';
/** `preview`: only production records choices. `unknown`: it may be stored or not, and could not be read either. */
export type MarketingSaveResult = 'stored' | 'limited' | 'preview' | 'failed' | 'unknown';

const REFUSALS: readonly unknown[] = ['limited', 'not_production', 'switched_off', 'draft_wording', 'not_ready', 'old_wording'];

/** Changes on their way, per person. Kept outside the screens: they go on when the person leaves. */
const savesOf = new Map<string, Promise<MarketingSaveResult>>();

async function readStored(userId: string): Promise<StoredMarketingChoice> {
  const response = await fetchWithLimit(ENDPOINT, { headers: { 'x-user-id': userId } });
  // Read also when it failed: Chromium keeps a request open for as long as nobody reads its answer.
  const body = await response?.json().catch(() => null);
  if (!response?.ok || typeof body?.available !== 'boolean' || typeof body.granted !== 'boolean') return 'unknown';
  if (!body.available) return 'unavailable';
  return body.granted ? 'yes' : 'no';
}

export async function readMarketingChoice(userId: string): Promise<StoredMarketingChoice> {
  await savesOf.get(userId);
  return readStored(userId);
}

/** Only `stored` means that the choice is on record. Never rejects. */
export function saveMarketingChoice(
  userId: string,
  choice: Omit<MarketingConsentChoice, 'userId' | 'textVersion'>,
): Promise<MarketingSaveResult> {
  const save = async (): Promise<MarketingSaveResult> => {
    const response = await fetchWithLimit(ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...choice, userId, textVersion: MARKETING_CONSENT_TEXT_VERSION }),
      keepalive: true,
    });
    const body = await response?.json().catch(() => null);
    if (body?.stored === true) return 'stored';
    if (body?.reason === 'limited') return 'limited';
    if (body?.reason === 'not_production') return 'preview';
    if (REFUSALS.includes(body?.reason) || [400, 401, 409].includes(response?.status ?? 0)) return 'failed';
    // No answer, or one that says only that something went wrong: it may be stored all the same.
    const stored = await readStored(userId);
    if (stored === 'unknown') return 'unknown';
    return stored === (choice.granted ? 'yes' : 'no') ? 'stored' : 'failed';
  };
  const result = save();
  savesOf.set(userId, result);
  return result;
}
