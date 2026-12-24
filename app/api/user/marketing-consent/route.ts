import { NextResponse } from 'next/server';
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
  draft_wording: 503,
  not_ready: 503,
  failed: 503,
};

/** `available: false`: migration 049 is not applied, so nothing can be on record and no screen should offer the choice. */
export async function GET() {
  const user = await requireAuth();
  if (!user) return json({ error: 'Unauthorized' }, 401);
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

  const result = await recordMarketingConsent(createServiceClient, user.id, choice.data);
  if (result === 'recorded' || result === 'unchanged') return json({ stored: true, granted: choice.data.granted });
  return json({ stored: false, reason: result }, STATUS[result]);
}
