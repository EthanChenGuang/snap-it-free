import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ requireAuth: vi.fn(), draft: false }));
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: mocks.requireAuth }));
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
// Only the sign-in checks and the draft switch are replaced; every query goes to the local database.
vi.mock('@/lib/admin/operator-access', async () => {
  const { createServiceClient } = await import('@/lib/supabase/service');
  return { getOperatorDataClient: async () => createServiceClient() };
});
vi.mock('@/lib/marketing/consent-text', async (original) => ({
  ...(await original<typeof import('@/lib/marketing/consent-text')>()),
  get MARKETING_CONSENT_IS_DRAFT() {
    return mocks.draft;
  },
}));

import { GET, PUT } from '@/app/api/user/marketing-consent/route';
import { funnelWindow, loadFunnelReport } from '@/lib/admin/onboarding-funnel';

const REST = `http://127.0.0.1:${process.env.REST_PORT}`;
const MIGRATION = 'supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql';
const USER = '00000000-0000-0000-0000-0000000000b1';
const NOW = new Date();

const psql = (...args: string[]) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', process.env.DB_PORT!, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAtX', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
const sql = (query: string) => psql('-c', query);

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
function serviceKey() {
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'service_role', exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${unsigned}.${crypto.createHmac('sha256', process.env.JWT_SECRET!).update(unsigned).digest('base64url')}`;
}

const put = async (granted: boolean, source = 'settings') => {
  const res = await PUT(new Request('http://local.test/', { method: 'PUT', body: JSON.stringify({ granted, language: 'it', source, userId: USER, textVersion: 'draft-1' }) }));
  return [res.status, await res.json()];
};
const get = async () => {
  const res = await GET(new Request('http://local.test/', { headers: { 'x-user-id': USER } }));
  return [res.status, await res.json()];
};
const report = (options = {}) => loadFunnelReport({ now: NOW, days: 28, mode: 'free', ...options });

/** PostgREST reloads its list of tables a moment after the change. */
async function schemaReloaded(exists: boolean) {
  sql(`notify pgrst, 'reload schema'`);
  await vi.waitFor(async () => {
    const res = await fetch(`${REST}/marketing_consent_events`, { method: 'HEAD', headers: { authorization: `Bearer ${serviceKey()}` } });
    expect(res.ok).toBe(exists);
  }, { timeout: 15_000, interval: 200 });
}

beforeAll(() => {
  const realFetch = globalThis.fetch;
  // PostgREST has no /rest/v1 prefix. Any other host than the local one is refused.
  vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
    const url = String(input).replace(`${REST}/rest/v1`, REST);
    if (!url.startsWith(`${REST}/`)) throw new Error('not the local database');
    return realFetch(url, init);
  });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', REST);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'placeholder');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', serviceKey());
  mocks.requireAuth.mockResolvedValue({ id: USER });
});
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'true');
  vi.stubEnv('VERCEL_ENV', 'production');
  mocks.draft = false;
});

describe('without migration 049, as in production today', () => {
  beforeAll(async () => {
    sql(`drop table public.onboarding_funnel_daily, public.marketing_consent_events;
      drop function public.record_onboarding_moves(smallint,text,jsonb), public.set_marketing_consent(uuid,boolean,text,text,text)`);
    await schemaReloaded(false);
  });

  it('answers in the defined way', async () => {
    expect(await get()).toEqual([200, { available: false, granted: false }]);
    expect(await put(true)).toEqual([503, { stored: false, reason: 'not_ready' }]);
    expect(await put(false)).toEqual([503, { stored: false, reason: 'not_ready' }]);
    expect(await report()).toEqual({ status: 'not_ready' });
  });
});

describe('with migration 049', () => {
  beforeAll(async () => {
    psql('-f', MIGRATION);
    sql(`insert into auth.users (id, email) values ('${USER}', 'b@example.test')`);
    await schemaReloaded(true);
  });
  const events = () => sql(`select granted, text_version, language, source from public.marketing_consent_events where user_id = '${USER}' order by id`);

  it('stores nothing outside production, and no yes to a draft', async () => {
    for (const env of ['preview', undefined]) {
      vi.stubEnv('VERCEL_ENV', env);
      expect(await put(true)).toEqual([200, { stored: false, reason: 'not_production' }]);
    }
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.draft = true;
    expect(await put(true)).toEqual([503, { stored: false, reason: 'draft_wording' }]);
    expect(events()).toBe('');
    expect(await get()).toEqual([200, { available: true, granted: false }]);
  });

  it('records, repeats, withdraws and limits like the function in 049', async () => {
    expect(await put(false)).toEqual([200, { stored: true, granted: false }]);
    expect(events()).toBe('');
    expect(await put(true, 'onboarding')).toEqual([200, { stored: true, granted: true }]);
    expect(await put(true)).toEqual([200, { stored: true, granted: true }]);
    expect(events()).toBe('t|draft-1|it|onboarding');
    expect(await get()).toEqual([200, { available: true, granted: true }]);
    expect(await put(false)).toEqual([200, { stored: true, granted: false }]);
    expect(await get()).toEqual([200, { available: true, granted: false }]);
    for (let i = 0; i < 9; i += 1) {
      await put(true);
      await put(false);
    }
    expect(await put(true)).toEqual([429, { stored: false, reason: 'limited' }]);
  });

  it('reports exactly what the table holds, over many pages', async () => {
    expect(await report()).toMatchObject({ status: 'ok', report: { empty: true } });
    const { loadFrom, targetFrom, from, to } = funnelWindow(NOW, 28);
    const steps = `array['hook','how','weekly','map','favorites','contact','trust','interests','mobility','city','preview','account','alerts']`;
    // Every forward move between two steps, 70 days, runs different on each row.
    sql(`insert into public.onboarding_funnel_daily
      select d::date, 1, 'free', a.s, b.s, 10 + (a.n * 7 + b.n * 3 + extract(day from d)::int) % 50
      from generate_series('${loadFrom}'::date, '${to}'::date, '1 day') d,
        unnest(${steps}) with ordinality a(s, n), unnest(${steps}) with ordinality b(s, n) where a.n < b.n;
      insert into public.onboarding_funnel_daily select d::date, 1, 'free', 'start', 'hook', 2000
      from generate_series('${loadFrom}'::date, '${to}'::date, '1 day') d`);
    expect(Number(sql('select count(*) from public.onboarding_funnel_daily'))).toBe(70 * 79);

    const result = await report();
    if (result.status !== 'ok') throw new Error(result.status);
    expect(result.report.flaggedDays).toEqual([]);
    expect(result.report.jumpCheck).toEqual({ active: true, uncheckedDays: [] });
    const atAccount = Number(sql(`select sum(runs) from public.onboarding_funnel_daily where to_step = 'account' and day between '${targetFrom}' and '${to}'`));
    expect(result.report.target).toMatchObject({ reached: { kind: 'exact', value: atAccount }, startedOn: loadFrom, timeUp: true });
    const sums = (column: string) =>
      Object.fromEntries(
        sql(`select ${column}, sum(runs) from public.onboarding_funnel_daily where day between '${from}' and '${to}' group by 1`)
          .split('\n').map((line) => line.split('|')).map(([step, runs]) => [step, Number(runs)]),
      );
    const reached = sums('to_step');
    const out = sums('from_step');
    expect(result.report.starts).toEqual({ kind: 'exact', value: 28 * 2000 });
    for (const { step, ...shown } of result.report.steps) {
      const more = (out[step] ?? 0) > reached[step];
      expect(shown, step).toMatchObject({
        reached: { kind: 'exact', value: reached[step] },
        left: more ? null : { kind: 'exact', value: reached[step] - (out[step] ?? 0) },
        moreOutThanIn: more,
      });
    }
  });
});
