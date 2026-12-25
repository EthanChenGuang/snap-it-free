import { fetchWithLimit } from '@/lib/fetch-with-limit';
import type { MarketingConsentChoice } from '@/lib/marketing/consent';

/** Everything visible about marketing emails, and every request about them. Off unless exactly "true". */
// Read as a literal so Next.js inlines it at build time.
export function isMarketingChoiceEnabled(
  value: string | undefined = process.env.NEXT_PUBLIC_MARKETING_CHOICE_ENABLED,
): boolean {
  return value === 'true';
}

const ENDPOINT = '/api/user/marketing-consent';

/** `unavailable`: nothing can be recorded here, so nothing is offered. `unknown`: it could not be read. */
export type StoredMarketingChoice = 'yes' | 'no' | 'unavailable' | 'unknown';
/** `preview`: only production records choices. */
export type MarketingSaveResult = 'stored' | 'limited' | 'preview' | 'failed';

/** Changes on their way, per person. Kept outside the screens: they go on when the person leaves. */
const savesOf = new Map<string, Promise<MarketingSaveResult>>();

async function readStored(): Promise<StoredMarketingChoice> {
  const response = await fetchWithLimit(ENDPOINT);
  // Read also when it failed: Chromium keeps a request open for as long as nobody reads its answer.
  const body = await response?.json().catch(() => null);
  if (!response?.ok || typeof body?.available !== 'boolean' || typeof body.granted !== 'boolean') return 'unknown';
  if (!body.available) return 'unavailable';
  return body.granted ? 'yes' : 'no';
}

export async function readMarketingChoice(userId: string): Promise<StoredMarketingChoice> {
  await savesOf.get(userId);
  return readStored();
}

/** Only `stored` means that the choice is on record. Never rejects. */
export function saveMarketingChoice(
  userId: string,
  choice: Omit<MarketingConsentChoice, 'userId'>,
): Promise<MarketingSaveResult> {
  const save = async (): Promise<MarketingSaveResult> => {
    const response = await fetchWithLimit(ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...choice, userId }),
      keepalive: true,
    });
    // Without an answer it may be stored all the same.
    if (!response) return (await readStored()) === (choice.granted ? 'yes' : 'no') ? 'stored' : 'failed';
    const body = await response.json().catch(() => null);
    if (body?.stored === true) return 'stored';
    if (body?.reason === 'limited') return 'limited';
    return body?.reason === 'not_production' ? 'preview' : 'failed';
  };
  const result = save();
  savesOf.set(userId, result);
  return result;
}
