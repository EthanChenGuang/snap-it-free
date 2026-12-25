import { NextResponse } from 'next/server';
import { marketingChoiceMode } from '@/lib/marketing/choice';
import {
  MarketingConsentChoiceSchema,
  readMarketingConsent,
  recordMarketingConsent,
  type MarketingConsentResult,
} from '@/lib/marketing/consent';
import { requireAuth } from '@/lib/supabase/auth';
import { createServiceClient } from '@/lib/supabase/service';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

const STATUS: Record<Exclude<MarketingConsentResult, 'recorded' | 'unchanged'>, number> = {
  not_production: 200,
  limited: 429,
  switched_off: 503,
  draft_wording: 503,
  old_wording: 409,
  not_ready: 503,
  failed: 503,
};

/** `available: false`: the flag is off or migration 049 is not applied, so no screen should offer the choice. */
export async function GET(request: Request) {
  const user = await requireAuth();
  if (!user) return json({ error: 'Unauthorized' }, 401);
  if (marketingChoiceMode() === 'off') return json({ available: false, granted: false });
  // The page may be out of date about who is signed in: never show it another person's choice.
  if (request.headers.get('x-user-id') !== user.id) return json({ error: 'Signed in as somebody else' }, 409);
  try {
    const granted = await readMarketingConsent(createServiceClient(), user.id);
    return json({ available: granted !== null, granted: granted === true });
  } catch (error) {
    console.error('[marketing-consent] read failed:', error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'Marketing consent unavailable' }, 503);
  }
}

/** Callers must read `stored`: only `true` means that the choice is on record. */
export async function PUT(request: Request) {
  const user = await requireAuth();
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const choice = MarketingConsentChoiceSchema.safeParse(await request.json().catch(() => null));
  if (!choice.success) return json({ error: 'Invalid marketing consent' }, 400);

  // Never record one person's choice for another.
  if (choice.data.userId !== user.id) return json({ error: 'Signed in as somebody else' }, 409);

  const result = await recordMarketingConsent(createServiceClient, user.id, choice.data);
  if (result === 'recorded' || result === 'unchanged') return json({ stored: true, granted: choice.data.granted });
  return json({ stored: false, reason: result }, STATUS[result]);
}
