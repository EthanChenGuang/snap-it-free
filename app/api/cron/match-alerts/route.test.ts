import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * D-07-32 / D-07-50 / T-07-05 regression: external alert cron must authenticate via
 * `Authorization: Bearer $CRON_SECRET`. A valid Bearer returns 200 with a processed
 * count; a missing or incorrect Bearer must return 401. This test locks that boundary
 * so a future change cannot silently weaken cron auth (e.g. by relying on a spoofable
 * User-Agent as the primary check).
 */

const summary = { processed: 3, matches: 1, pushes: 1, stoppedEarly: false };
const processPendingListingEvents = vi.fn().mockResolvedValue(summary);
const createServiceClient = vi.fn().mockReturnValue({});

vi.mock('@/lib/alerts/process-events', () => ({
  processPendingListingEvents,
}));

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient,
}));

const steps: string[] = [];
const report = { enabled: true, keys: ['openrouter'], events: null as unknown, catchUp: null as unknown };
const phase = { wanted: 1, translated: 1, failed: 0, reasons: {}, stopped: null, costUsd: 0 };
vi.mock('@/lib/listings/auto-translate', () => ({
  openAutoTranslation: async () => ({
    report,
    waitForTranslation: true,
    beforeMatching: async () => void steps.push('events'),
    catchUp: async () => void steps.push('catch-up'),
  }),
}));

const ORIGINAL_ENV = { ...process.env };

describe('GET /api/cron/match-alerts — Bearer auth (D-07-32)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.unstubAllEnvs();
    process.env = { ...ORIGINAL_ENV };
    steps.length = 0;
    Object.assign(report, { events: phase, catchUp: phase });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const call = async () => {
    process.env.CRON_SECRET = 'test-secret-123';
    const { GET } = await import('./route');
    return GET(new Request('http://localhost/api/cron/match-alerts', { headers: { authorization: 'Bearer test-secret-123' } }));
  };

  it('translates the listings of pending events, then matches, then catches up', async () => {
    processPendingListingEvents.mockImplementationOnce(async () => (steps.push('match'), summary));
    await call();
    expect(steps).toEqual(['events', 'match', 'catch-up']);
    expect(processPendingListingEvents).toHaveBeenCalledWith({}, { waitForTranslation: true });
    expect(console.log).toHaveBeenCalledWith(`[translate] ${JSON.stringify(report)}`);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ['a provider without credit', { ...phase, failed: 1, reasons: { 'openrouter no_credit': 1 }, stopped: 'no_provider' }],
    ['a failed read', { error: 'connection lost' }],
  ])('logs %s as an error', async (_name, events) => {
    report.events = events;
    expect((await (await call()).json()).translation.events).toEqual(events);
    expect(console.error).toHaveBeenCalledWith(`[translate] ${JSON.stringify(report)}`);
  });

  it('still logs the translation when matching fails', async () => {
    processPendingListingEvents.mockRejectedValueOnce(new Error('connection lost'));
    expect((await call()).status).toBe(500);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('[translate]'));
  });

  it('returns 200 with processed count when Bearer matches CRON_SECRET', async () => {
    process.env.CRON_SECRET = 'test-secret-123';

    const { GET } = await import('./route');
    const request = new Request('http://localhost/api/cron/match-alerts', {
      headers: { authorization: 'Bearer test-secret-123' },
    });

    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ ...summary, translation: report });
    expect(processPendingListingEvents).toHaveBeenCalledTimes(1);
  });

  it('returns 401 when Authorization header is missing', async () => {
    process.env.CRON_SECRET = 'test-secret-123';

    const { GET } = await import('./route');
    const request = new Request('http://localhost/api/cron/match-alerts');

    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body).toEqual({ error: 'Unauthorized' });
    expect(processPendingListingEvents).not.toHaveBeenCalled();
  });

  it('returns 401 when Bearer token is wrong', async () => {
    process.env.CRON_SECRET = 'test-secret-123';

    const { GET } = await import('./route');
    const request = new Request('http://localhost/api/cron/match-alerts', {
      headers: { authorization: 'Bearer wrong-secret' },
    });

    const response = await GET(request);

    expect(response.status).toBe(401);
    expect(processPendingListingEvents).not.toHaveBeenCalled();
  });

  it.each(['test', 'production'])('does not accept a scheduler User-Agent instead of the Bearer (%s)', async (env) => {
    vi.stubEnv('NODE_ENV', env);
    process.env.CRON_SECRET = 'test-secret-123';

    const { GET } = await import('./route');
    const request = new Request('http://localhost/api/cron/match-alerts', {
      headers: { 'user-agent': 'vercel-cron/1.0' },
    });

    const response = await GET(request);

    expect(response.status).toBe(401);
    expect(processPendingListingEvents).not.toHaveBeenCalled();
  });
});
