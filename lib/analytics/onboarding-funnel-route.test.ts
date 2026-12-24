import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FUNNEL_VERSION } from './onboarding-funnel';

const db = vi.hoisted(() => ({
  createServiceClient: vi.fn(),
  rpc: vi.fn(),
  abortSignal: vi.fn(),
}));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: db.createServiceClient }));

import { POST } from '@/app/api/onboarding/funnel/route';

const VALID = { v: FUNNEL_VERSION, mode: 'free', moves: [['start', 'hook'], ['hook', 'how']] };

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request('https://x.test/api/onboarding/funnel', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

let logged: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', '');
  db.abortSignal.mockReset().mockResolvedValue({ error: null });
  db.rpc.mockReset().mockReturnValue({ abortSignal: db.abortSignal });
  db.createServiceClient.mockReset().mockReturnValue({ rpc: db.rpc });
  logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => {}),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const logLines = () => logged.flatMap((spy) => spy.mock.calls.map((call: unknown[]) => call.join(' ')));

describe('POST /api/onboarding/funnel', () => {
  it('records the moves in production and answers 204', async () => {
    const res = await post(VALID);
    expect(res.status).toBe(204);
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc).toHaveBeenCalledWith('record_onboarding_moves', {
      p_flow_version: FUNNEL_VERSION,
      p_mode: 'free',
      p_moves: VALID.moves,
    });
    expect(db.abortSignal.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
    expect(logLines()).toEqual([]);
  });

  it.each<[string, () => void]>([
    ['VERCEL_ENV=preview', () => vi.stubEnv('VERCEL_ENV', 'preview')],
    ['VERCEL_ENV=development', () => vi.stubEnv('VERCEL_ENV', 'development')],
    ['VERCEL_ENV unset', () => vi.stubEnv('VERCEL_ENV', undefined)],
    ['the flag off', () => vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', '')],
    ['onboarding not running', () => vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', '')],
  ])('answers 204 and never opens the database with %s', async (_name, arrange) => {
    arrange();
    expect((await post(VALID)).status).toBe(204);
    expect(db.createServiceClient).not.toHaveBeenCalled();
  });

  const chain17 = Array.from({ length: 17 }, () => ['hook', 'how']);
  it.each<[string, unknown, number]>([
    ['another version', { ...VALID, v: FUNNEL_VERSION + 1 }, 400],
    ['no version', { mode: 'free', moves: VALID.moves }, 400],
    ['a mode that is not this build', { ...VALID, mode: 'paid' }, 400],
    ['an unknown step', { ...VALID, moves: [['hook', 'nowhere']] }, 400],
    ['a backward move', { ...VALID, moves: [['how', 'hook']] }, 400],
    ['a broken chain', { ...VALID, moves: [['start', 'hook'], ['how', 'weekly']] }, 400],
    ['an end of the other mode', { ...VALID, moves: [['account', 'paywall_closed']] }, 400],
    ['no moves', { ...VALID, moves: [] }, 400],
    ['17 moves', { ...VALID, moves: chain17 }, 400],
    ['a move of three', { ...VALID, moves: [['start', 'hook', 'how']] }, 400],
    ['an extra field', { ...VALID, email: 'a@b.test' }, 400],
    ['a list', [], 400],
    ['no JSON', '{', 400],
    ['more than 2 KB', { ...VALID, pad: 'x'.repeat(2048) }, 413],
    ['more than 2 KB in fewer characters', `"${'零'.repeat(700)}"`, 413],
  ])('refuses %s', async (_name, body, status) => {
    expect((await post(body)).status).toBe(status);
    expect(db.createServiceClient).not.toHaveBeenCalled();
    expect(logLines()).toEqual([]);
  });

  it.each(['cross-site', 'same-site', 'none'])('refuses Sec-Fetch-Site: %s', async (site) => {
    expect((await post(VALID, { 'sec-fetch-site': site })).status).toBe(403);
    expect(db.createServiceClient).not.toHaveBeenCalled();
  });

  it('accepts a browser that does not send Sec-Fetch-Site', async () => {
    const res = await POST(new Request('https://x.test/api/onboarding/funnel', { method: 'POST', body: JSON.stringify(VALID) }));
    expect(res.status).toBe(204);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void]>([
    ['returns an error', () => db.abortSignal.mockResolvedValue({ error: { message: 'boom', details: 'Failing row contains (hook, how)' } })],
    ['throws', () => db.abortSignal.mockRejectedValue(new Error('boom'))],
    ['is not configured', () => db.createServiceClient.mockImplementation(() => { throw new Error('boom'); })],
  ])('still answers 204 when the database %s, and logs the message only', async (_name, arrange) => {
    arrange();
    expect((await post(VALID)).status).toBe(204);
    expect(logLines()).toEqual(['[onboarding/funnel] write failed: boom']);
  });

  it('never touches the address, browser, cookies or session', () => {
    const source = readFileSync(path.resolve(__dirname, '../../app/api/onboarding/funnel/route.ts'), 'utf8');
    expect(source).not.toMatch(/user-agent|x-forwarded-for|x-real-ip|cookie|next\/headers|supabase\/(server|auth)|\.ip\b/i);
    expect([...source.matchAll(/headers\.get\('([^']+)'\)/g)].map((m) => m[1])).toEqual(['sec-fetch-site']);
  });
});
