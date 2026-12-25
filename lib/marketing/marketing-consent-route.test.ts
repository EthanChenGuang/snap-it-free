import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  createServiceClient: vi.fn(),
  rpc: vi.fn(),
  read: vi.fn(),
  text: { MARKETING_CONSENT_IS_DRAFT: false, MARKETING_CONSENT_TEXT_VERSION: 'v-test' },
}));
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: mocks.requireAuth }));
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: mocks.createServiceClient }));
vi.mock('@/lib/marketing/consent-text', () => mocks.text);

import { GET, PUT } from '@/app/api/user/marketing-consent/route';

const USER = '00000000-0000-0000-0000-0000000000a1';
const YES = { granted: true, language: 'it', source: 'onboarding', userId: USER, textVersion: 'v-test' };
const NO = { ...YES, granted: false, source: 'settings' };
const MISSING = [{ code: 'PGRST205' }, { code: 'PGRST202' }, { code: '42P01' }, { code: '42883' }];

const put = (body: unknown) =>
  PUT(new Request('https://x.test/api/user/marketing-consent', { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const get = (person: string | null = USER) =>
  GET(new Request('https://x.test/api/user/marketing-consent', { headers: person ? { 'x-user-id': person } : {} }));
const answer = async (response: Response) => [response.status, await response.json()];

let filters: unknown[];
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'true');
  mocks.text.MARKETING_CONSENT_IS_DRAFT = false;
  mocks.requireAuth.mockReset().mockResolvedValue({ id: USER, email: 'someone@example.test' });
  mocks.rpc.mockReset().mockResolvedValue({ data: 'recorded', error: null });
  mocks.read.mockReset().mockResolvedValue({ data: null, error: null });
  filters = [];
  const query = {
    select: (...a: unknown[]) => (filters.push(['select', ...a]), query),
    eq: (...a: unknown[]) => (filters.push(['eq', ...a]), query),
    order: (...a: unknown[]) => (filters.push(['order', ...a]), query),
    limit: (...a: unknown[]) => (filters.push(['limit', ...a]), query),
    maybeSingle: mocks.read,
  };
  mocks.createServiceClient.mockReset().mockReturnValue({
    rpc: mocks.rpc,
    from: (table: string) => (filters.push(['from', table]), query),
  });
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('GET /api/user/marketing-consent', () => {
  it('refuses a signed-out request without opening the database', async () => {
    mocks.requireAuth.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it('reads the latest choice of the signed-in user only; no row means no', async () => {
    expect(await answer(await get())).toEqual([200, { available: true, granted: false }]);
    expect(filters).toEqual([
      ['from', 'marketing_consent_events'], ['select', 'granted'], ['eq', 'user_id', USER], ['order', 'id', { ascending: false }], ['limit', 1],
    ]);
    mocks.read.mockResolvedValue({ data: { granted: true }, error: null });
    const res = await get();
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await answer(res)).toEqual([200, { available: true, granted: true }]);
  });

  it.each([['somebody else', 'someone-else'], ['nobody', null]])('does not answer a page opened for %s', async (_name, person) => {
    expect((await get(person)).status).toBe(409);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it('still answers people who may want to withdraw after the switch-off', async () => {
    vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'withdraw');
    mocks.read.mockResolvedValue({ data: { granted: true }, error: null });
    expect(await answer(await get())).toEqual([200, { available: true, granted: true }]);
  });

  it('answers without opening the database while the flag is off', async () => {
    vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', '');
    expect(await answer(await get())).toEqual([200, { available: false, granted: false }]);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it.each(MISSING)('says it is not available while the table does not exist ($code)', async (error) => {
    mocks.read.mockResolvedValue({ data: null, error: { ...error, message: 'missing' } });
    expect(await answer(await get())).toEqual([200, { available: false, granted: false }]);
  });

  it('never reports a failed read as a no', async () => {
    mocks.read.mockResolvedValue({ data: null, error: { message: 'boom' } });
    expect(await answer(await get())).toEqual([503, { error: 'Marketing consent unavailable' }]);
    mocks.createServiceClient.mockImplementation(() => { throw new Error('Missing key'); });
    expect((await get()).status).toBe(503);
  });
});

describe('PUT /api/user/marketing-consent', () => {
  it('refuses a signed-out request without opening the database', async () => {
    mocks.requireAuth.mockResolvedValue(null);
    expect((await put(YES)).status).toBe(401);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it('records the choice for the session user with the server\'s wording version', async () => {
    expect(await answer(await put(YES))).toEqual([200, { stored: true, granted: true }]);
    expect(mocks.rpc).toHaveBeenCalledWith('set_marketing_consent', {
      p_user_id: USER, p_granted: true, p_text_version: 'v-test', p_language: 'it', p_source: 'onboarding',
    });
    expect(await answer(await put(NO))).toEqual([200, { stored: true, granted: false }]);
  });

  it('treats an unchanged choice as stored', async () => {
    mocks.rpc.mockResolvedValue({ data: 'unchanged', error: null });
    expect(await answer(await put(YES))).toEqual([200, { stored: true, granted: true }]);
  });

  it('says when the daily limit on agreeing is reached', async () => {
    mocks.rpc.mockResolvedValue({ data: 'limited', error: null });
    expect(await answer(await put(YES))).toEqual([429, { stored: false, reason: 'limited' }]);
  });

  it.each([
    ['no JSON', '{'],
    ['no choice', { language: 'it', source: 'settings' }],
    ['a choice that is not true or false', { ...YES, granted: 'false' }],
    ['another language', { ...YES, language: 'fr' }],
    ['a source this route does not serve', { ...YES, source: 'unsubscribe' }],
    ['a choice of nobody', { ...YES, userId: undefined }],
    ['an unknown field', { ...YES, user_id: 'x' }],
  ])('refuses %s', async (_name, body) => {
    expect((await put(body)).status).toBe(400);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it.each(['preview', 'development', undefined])('stores nothing with VERCEL_ENV=%s', async (env) => {
    vi.stubEnv('VERCEL_ENV', env);
    for (const body of [YES, NO]) {
      expect(await answer(await put(body))).toEqual([200, { stored: false, reason: 'not_production' }]);
    }
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it('refuses a choice made by somebody who is no longer the one signed in', async () => {
    expect((await put({ ...YES, userId: 'someone-else' })).status).toBe(409);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
  });

  it.each([['an earlier', 'v-old'], ['no', undefined]])('refuses a yes given to %s version of the wording, never a withdrawal', async (_name, textVersion) => {
    expect(await answer(await put({ ...YES, textVersion }))).toEqual([409, { stored: false, reason: 'old_wording' }]);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
    expect(await answer(await put({ ...NO, textVersion }))).toEqual([200, { stored: true, granted: false }]);
  });

  it.each(['', 'withdraw'])('records no yes with the flag at "%s", but still lets people withdraw', async (flag) => {
    vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', flag);
    expect(await answer(await put(YES))).toEqual([503, { stored: false, reason: 'switched_off' }]);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
    expect(await answer(await put(NO))).toEqual([200, { stored: true, granted: false }]);
  });

  it('records no yes to wording that is still a draft, but always lets people withdraw', async () => {
    mocks.text.MARKETING_CONSENT_IS_DRAFT = true;
    expect(await answer(await put(YES))).toEqual([503, { stored: false, reason: 'draft_wording' }]);
    expect(mocks.createServiceClient).not.toHaveBeenCalled();
    expect(await answer(await put(NO))).toEqual([200, { stored: true, granted: false }]);
  });

  it.each(MISSING)('stores nothing and says so while the function does not exist ($code)', async (error) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { ...error, message: 'missing' } });
    expect(await answer(await put(YES))).toEqual([503, { stored: false, reason: 'not_ready' }]);
  });

  it('reports a failed write, and logs neither the user nor the choice', async () => {
    const failed = [503, { stored: false, reason: 'failed' }];
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'boom', details: `Failing row contains (${USER}, t)` } });
    expect(await answer(await put(YES))).toEqual(failed);
    mocks.rpc.mockResolvedValue({ data: 'something new', error: null });
    expect(await answer(await put(YES))).toEqual(failed);
    mocks.rpc.mockRejectedValue(new Error('boom'));
    expect(await answer(await put(YES))).toEqual(failed);
    const lines = JSON.stringify(logged.mock.calls);
    expect(lines).toContain('boom');
    expect(lines).not.toMatch(/0000a1|example\.test|granted/);
  });
});
