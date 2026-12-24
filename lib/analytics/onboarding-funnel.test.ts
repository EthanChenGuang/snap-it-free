// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INITIAL_ONBOARDING_STATE,
  onboardingReducer,
  type OnboardingAction,
  type OnboardingState,
} from '@/lib/paywall/onboarding-flow';
import {
  FUNNEL_ENDS,
  FUNNEL_ENDPOINT,
  FUNNEL_MAX_MOVES,
  FUNNEL_STEPS,
  FUNNEL_VERSION,
  areFunnelMovesValid,
  createFunnelRun,
  funnelMode,
  isFunnelFlagEnabled,
  isFunnelMoveAllowed,
  startFunnelRun,
  type FunnelMode,
  type FunnelMove,
} from './onboarding-funnel';
import { writeFunnelOptOut } from './onboarding-funnel-opt-out';

const migration = readFileSync(
  path.resolve(__dirname, '../../supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql'),
  'utf8',
);

describe('flag and mode', () => {
  it('is on only for the exact string "true"', () => {
    expect(isFunnelFlagEnabled('true')).toBe(true);
    for (const value of [undefined, '', 'false', '1', 'TRUE', ' true']) expect(isFunnelFlagEnabled(value)).toBe(false);
  });

  it('follows the build: paid, free, or none when onboarding does not run', () => {
    expect(funnelMode(false, true)).toBe('paid');
    expect(funnelMode(true, true)).toBe('paid');
    expect(funnelMode(true, false)).toBe('free');
    expect(funnelMode(false, false)).toBeNull();
  });
});

describe('code and migration 049 agree', () => {
  // A step added in code but not in SQL makes the database refuse whole batches while the route still answers 204.
  const listBefore = (column: string) => {
    const match = migration.match(new RegExp(`array_position\\(array\\[([^\\]]+)\\], ${column}\\)`));
    return [...(match?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  };
  const quoted = (text: string) => [...text.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const constraint = (name: string) =>
    migration.match(new RegExp(`constraint ${name} check \\(([\\s\\S]*?)\\n  \\)`))?.[1] ?? '';

  it('lists the same steps and ends in the same order', () => {
    expect(listBefore('from_step')).toEqual(['start', ...FUNNEL_STEPS]);
    expect(listBefore('to_step')).toEqual(['start', ...FUNNEL_STEPS, ...FUNNEL_ENDS]);
  });

  it('allows the same ends per mode', () => {
    const inSql = (name: string) => quoted(constraint(name).split(' or ')[0]);
    const endsFor = (mode: FunnelMode, from: string) => FUNNEL_ENDS.filter((end) => isFunnelMoveAllowed(mode, from, end));
    expect(inSql('onboarding_funnel_free_ends')).toEqual(endsFor('free', 'account'));
    expect(inSql('onboarding_funnel_paid_ends')).toEqual(endsFor('paid', 'paywall'));
  });

  it('accepts exactly the 178 rows per day the reviewer counted in SQL', () => {
    const names = ['start', ...FUNNEL_STEPS, ...FUNNEL_ENDS, 'invented'];
    const accepted = (['free', 'paid'] as const).flatMap((mode) =>
      names.flatMap((from) => names.filter((to) => isFunnelMoveAllowed(mode, from, to))),
    );
    expect(accepted).toHaveLength(178);
  });

  it('uses a version the table accepts, and never needs more moves than the function takes', () => {
    expect(FUNNEL_VERSION).toBeGreaterThanOrEqual(1);
    expect(FUNNEL_VERSION).toBeLessThanOrEqual(20);
    expect(migration).toContain(`not between 1 and ${FUNNEL_MAX_MOVES} then`);
    expect(FUNNEL_STEPS.length + 1).toBeLessThanOrEqual(FUNNEL_MAX_MOVES);
  });
});

describe('areFunnelMovesValid', () => {
  it.each<[string, FunnelMode, FunnelMove[], boolean]>([
    ['a free run', 'free', [['start', 'hook'], ['hook', 'preview'], ['preview', 'account'], ['account', 'finished_guest']], true],
    ['a later batch', 'paid', [['alerts', 'paywall'], ['paywall', 'checkout']], true],
    ['nothing', 'free', [], false],
    ['a gap in the chain', 'free', [['start', 'hook'], ['how', 'weekly']], false],
    ['a backward move', 'free', [['how', 'hook']], false],
    ['a repeated step', 'free', [['how', 'how']], false],
    ['a move after an end', 'paid', [['paywall', 'checkout'], ['checkout', 'paywall_closed']], false],
    ['a start past hook', 'free', [['start', 'how']], false],
    ['a paywall in free mode', 'free', [['account', 'paywall']], false],
    ['finished in paid mode', 'paid', [['alerts', 'finished']], false],
    ['an unknown step', 'free', [['hook', 'nowhere']], false],
  ])('%s', (_name, mode, moves, expected) => {
    expect(areFunnelMovesValid(mode, moves)).toBe(expected);
  });
});

describe('createFunnelRun', () => {
  const recorded = (mode: FunnelMode, from: Parameters<typeof createFunnelRun>[0]['from']) => {
    const sent: FunnelMove[][] = [];
    return { sent, run: createFunnelRun({ mode, from, mayCount: () => true, send: (moves) => sent.push(moves) }) };
  };

  it('counts forward moves once, whatever the visitor does with Back', () => {
    const { run, sent } = recorded('free', 'start');
    for (const step of ['hook', 'how', 'hook', 'how', 'weekly'] as const) run.reach(step);
    run.flush();
    run.flush();
    expect(sent).toEqual([[['start', 'hook'], ['hook', 'how'], ['how', 'weekly']]]);
  });

  it('sends only what is new the next time', () => {
    const { run, sent } = recorded('free', 'start');
    run.reach('hook');
    run.flush();
    run.reach('how');
    run.flush();
    expect(sent).toEqual([[['start', 'hook']], [['hook', 'how']]]);
  });

  it('sends at once on an end and then counts nothing more', () => {
    const { run, sent } = recorded('paid', 'paywall');
    run.end('checkout');
    run.end('paywall_closed');
    run.reach('paywall');
    run.flush();
    expect(sent).toEqual([[['paywall', 'checkout']]]);
  });

  it('drops unsent moves and stops for good once counting is switched off', () => {
    let allowed = true;
    const sent: FunnelMove[][] = [];
    const run = createFunnelRun({ mode: 'free', from: 'start', mayCount: () => allowed, send: (moves) => sent.push(moves) });
    run.reach('hook');
    allowed = false;
    run.flush();
    allowed = true;
    run.reach('how');
    run.flush();
    expect(sent).toEqual([]);
  });

  // PLAN 4.1: whatever a run does, moves into a step minus moves out of it is the step it was left at.
  it.each(['free', 'paid'] as const)('totals balance over random runs on the real reducer (%s)', (mode) => {
    let seed = 20261224;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const into = new Map<string, number>();
    const out = new Map<string, number>();
    const left = new Map<string, number>();
    const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
    let invalid = 0;
    let longest = 0;
    let emailTabs = 0;

    for (let i = 0; i < 20_000; i += 1) {
      const capabilities = { alertsAvailable: random() < 0.7, withPaywall: mode === 'paid', contactAvailable: random() < 0.7 };
      let furthest = 'start';
      let ended = false;
      const send = (moves: FunnelMove[]) => {
        if (!areFunnelMovesValid(mode, moves)) invalid += 1;
        longest = Math.max(longest, moves.length);
        for (const [from, to] of moves) {
          bump(out, from);
          bump(into, to);
          furthest = to;
          if ((FUNNEL_ENDS as readonly string[]).includes(to)) ended = true;
        }
      };
      let run = createFunnelRun({ mode, from: 'start', mayCount: () => true, send });
      let state: OnboardingState = { ...INITIAL_ONBOARDING_STATE, ...capabilities };
      const act = (action: OnboardingAction) => {
        state = onboardingReducer(state, action);
        if (state.screen === 'done') run.end('finished');
        else run.reach(state.screen);
      };
      run.reach('hook');
      const steps = Math.floor(random() * 60);
      for (let n = 0; n < steps && !ended; n += 1) {
        if (state.screen === 'paywall') {
          run.end(pick(['paywall_closed', 'checkout', 'already_subscribed'] as const));
          break;
        }
        if (state.screen === 'account' && random() < 0.2) {
          if (mode === 'free' && random() < 0.5) {
            run.end('finished_guest');
            break;
          }
          // The emailed link opens a new tab without saved state; the old tab stops here.
          run.flush();
          if (furthest === 'account') {
            emailTabs += 1;
            run = createFunnelRun({ mode, from: 'account', mayCount: () => true, send });
            state = { ...INITIAL_ONBOARDING_STATE, ...capabilities };
            run.reach('hook');
            continue;
          }
        }
        if (random() < 0.1) run.flush();
        act(
          pick<OnboardingAction>([
            { type: 'next' }, { type: 'next' }, { type: 'next' }, { type: 'back' }, { type: 'skip' },
            { type: 'toggleInterest', interest: 'books' }, { type: 'selectMobility', mobility: 'bike' },
            { type: 'selectCity', city: 'venice' }, { type: 'setContactAvailable', available: random() < 0.5 },
            ...(state.screen === 'preview' && mode === 'paid' ? [{ type: 'goTo', screen: 'paywall' } as const] : []),
          ]),
        );
      }
      run.flush();
      if (!ended) bump(left, furthest);
    }

    expect(invalid).toBe(0);
    expect(longest).toBeLessThanOrEqual(FUNNEL_MAX_MOVES);
    expect(emailTabs).toBeGreaterThan(100);
    expect(into.get('hook')).toBe(20_000);
    for (const step of FUNNEL_STEPS) {
      expect((into.get(step) ?? 0) - (out.get(step) ?? 0), step).toBe(left.get(step) ?? 0);
    }
    const ends = FUNNEL_ENDS.reduce((sum, end) => sum + (into.get(end) ?? 0), 0);
    expect(ends).toBeGreaterThan(100);
    expect([...left.values()].reduce((a, b) => a + b, 0) + ends).toBe(20_000);
  });
});

describe('startFunnelRun', () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', '');
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    for (const name of ['globalPrivacyControl', 'doNotTrack']) Reflect.deleteProperty(navigator, name);
  });

  const visit = (search = '') => {
    const run = startFunnelRun({ search, savedScreen: null });
    run?.reach('hook');
    run?.flush();
    return run;
  };

  it('posts version, mode and moves, without cookies, referrer or anything in the address', () => {
    visit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(FUNNEL_ENDPOINT);
    expect(url).not.toContain('?');
    expect(JSON.parse(init?.body as string)).toEqual({ v: FUNNEL_VERSION, mode: 'free', moves: [['start', 'hook']] });
    expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' });
    expect(localStorage).toHaveLength(0);
  });

  it.each<[string, () => void, string?]>([
    ['a Preview build', () => vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'preview')],
    ['a local build', () => vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', '')],
    ['the flag off', () => vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', '')],
    ['onboarding not running', () => vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', '')],
    ['?onboarding=1', () => {}, '?onboarding=1'],
    ['the opt-out', () => void writeFunnelOptOut(true)],
    [
      'an unreadable opt-out',
      () =>
        void vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new Error('SecurityError');
        }),
    ],
    ['Global Privacy Control', () => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true })],
    ['Do Not Track', () => Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true })],
  ])('sends nothing with %s', (_name, arrange, search) => {
    arrange();
    visit(search);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with the flag off does not even look at the opt-out', () => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', '');
    const read = vi.spyOn(Storage.prototype, 'getItem');
    expect(visit()).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('ignores a failed or impossible request', async () => {
    // Not a vi.fn: a spy handles the rejection itself, and a missing catch would go unnoticed.
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    expect(() => visit()).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    vi.stubGlobal('fetch', () => {
      throw new Error('blocked');
    });
    expect(() => visit()).not.toThrow();
  });

  const firstMoveAfter = (search: string, savedScreen: Parameters<typeof startFunnelRun>[0]['savedScreen']) => {
    const run = startFunnelRun({ search, savedScreen });
    run?.reach('hook');
    run?.reach('account');
    run?.reach('alerts');
    if (funnelMode() === 'paid') run?.end('paywall_closed');
    run?.flush();
    return fetchMock.mock.calls.flatMap(([, init]) => JSON.parse(init?.body as string).moves as FunnelMove[]);
  };

  it('back from Google: continues from the saved step without a new start', () => {
    expect(firstMoveAfter('?onboarding=resume', 'account')).toEqual([['account', 'alerts']]);
  });

  it('emailed link in a new tab: continues from account without a new start', () => {
    expect(firstMoveAfter('?onboarding=resume', null)).toEqual([['account', 'alerts']]);
  });

  it('emailed link from the paywall continues from the paywall, in paid mode only', () => {
    expect(firstMoveAfter('?onboarding=resume&resume_step=paywall', null)).toEqual([['account', 'alerts']]);
    fetchMock.mockClear();
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
    expect(firstMoveAfter('?onboarding=resume&resume_step=paywall', null)).toEqual([['paywall', 'paywall_closed']]);
  });

  it.each(['reload', 'back_forward'])('a %s of the resume address is a run that was already counted', (type) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry]);
    expect(startFunnelRun({ search: '?onboarding=resume', savedScreen: null })).toBeNull();
    expect(startFunnelRun({ search: '?onboarding=resume&resume_step=paywall', savedScreen: null })).toBeNull();
    expect(startFunnelRun({ search: '?onboarding=resume', savedScreen: 'paywall' })).toBeNull();
    // Saved right before leaving for sign-in, so nothing past account was counted yet.
    expect(startFunnelRun({ search: '?onboarding=resume', savedScreen: 'account' })).not.toBeNull();
    // PLAN 4.6: a reload before the account step is a new opening of the flow.
    expect(startFunnelRun({ search: '', savedScreen: null })).not.toBeNull();
  });

  it('knows whether it is still counting', () => {
    const run = startFunnelRun({ search: '', savedScreen: null })!;
    expect(run.isCounting()).toBe(true);
    writeFunnelOptOut(true);
    expect(run.isCounting()).toBe(false);
    writeFunnelOptOut(false);
    run.end('finished');
    expect(run.isCounting()).toBe(false);
  });

  it('a paywall saved by a paid build is not counted by a free one', () => {
    expect(startFunnelRun({ search: '?onboarding=resume', savedScreen: 'paywall' })).toBeNull();
  });
});
