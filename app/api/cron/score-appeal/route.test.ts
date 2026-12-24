import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { scoreUnscoredListings } = vi.hoisted(() => ({ scoreUnscoredListings: vi.fn() }));
vi.mock('@/lib/listings/appeal-score', () => ({ scoreUnscoredListings }));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: () => ({}) }));

import { GET } from './route';

const get = (headers: Record<string, string>) =>
  GET(new Request('http://localhost/api/cron/score-appeal', { headers }));

describe('GET /api/cron/score-appeal', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CRON_SECRET', 'test-secret-123');
    vi.stubEnv('GEMINI_API_KEY', 'placeholder');
    scoreUnscoredListings.mockReset().mockResolvedValue({ scored: 1, failed: 0, inputTokens: 0, outputTokens: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('runs with the matching Bearer', async () => {
    const res = await get({ authorization: 'Bearer test-secret-123', 'user-agent': 'vercel-cron/1.0' });
    expect(res.status).toBe(200);
    expect(scoreUnscoredListings).toHaveBeenCalledTimes(1);
  });

  it('refuses a scheduler User-Agent without the Bearer', async () => {
    const res = await get({ 'user-agent': 'vercel-cron/1.0' });
    expect(res.status).toBe(401);
    expect(scoreUnscoredListings).not.toHaveBeenCalled();
  });
});
