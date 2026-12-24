import { z } from 'zod';
import {
  FUNNEL_MAX_MOVES,
  FUNNEL_VERSION,
  areFunnelMovesValid,
  funnelMode,
  isFunnelFlagEnabled,
} from '@/lib/analytics/onboarding-funnel';
import { createServiceClient } from '@/lib/supabase/service';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 2048;
const DATABASE_TIMEOUT_MS = 2000;

const BodySchema = z.strictObject({
  v: z.literal(FUNNEL_VERSION),
  mode: z.enum(['free', 'paid']),
  moves: z.array(z.tuple([z.string(), z.string()])).min(1).max(FUNNEL_MAX_MOVES),
});

const empty = (status: number) => new Response(null, { status });

/** The body as text, or null as soon as it exceeds the limit. */
async function readLimitedBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * Adds one run's moves to the daily onboarding totals. Reads nothing about the visitor and never logs the body.
 * Previews share the production database, so anything but a production deployment returns before writing.
 */
export async function POST(request: Request) {
  const mode = funnelMode();
  if (process.env.VERCEL_ENV !== 'production' || !isFunnelFlagEnabled() || !mode) return empty(204);

  // Easy to fake; only a first filter. Browsers without the header are let through.
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') return empty(403);

  let text: string | null;
  let body: unknown;
  try {
    text = await readLimitedBody(request);
    if (text === null) return empty(413);
    body = JSON.parse(text);
  } catch {
    return empty(400);
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success || parsed.data.mode !== mode || !areFunnelMovesValid(mode, parsed.data.moves)) return empty(400);

  try {
    const { error } = await createServiceClient()
      .rpc('record_onboarding_moves', { p_flow_version: FUNNEL_VERSION, p_mode: mode, p_moves: parsed.data.moves })
      .abortSignal(AbortSignal.timeout(DATABASE_TIMEOUT_MS));
    if (error) console.error('[onboarding/funnel] write failed:', error.message);
  } catch (error) {
    console.error('[onboarding/funnel] write failed:', error instanceof Error ? error.message : 'unknown error');
  }
  return empty(204);
}
