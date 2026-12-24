import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { FUNNEL_ENDPOINT, areFunnelMovesValid, type FunnelMode, type FunnelMove } from '@/lib/analytics/onboarding-funnel';
import { ONBOARDING_RESUME_STORAGE_KEY, RESUME_TTL_MS } from '@/lib/paywall/onboarding-flow';
import { FILTER_PREFS_STORAGE_KEY } from '@/lib/filter-prefs/storage';
import type { AppLanguage } from '@/messages';
import { writeFunnelOptOut } from '@/lib/analytics/onboarding-funnel-opt-out';
import { OnboardingFlow } from './OnboardingFlow';
import { PaywallScreen } from './PaywallScreen';

const env = vi.hoisted(() => ({ user: null as null | { id: string }, push: true, emailRedirects: [] as string[], beforeEmail: undefined as undefined | (() => void) }));

vi.mock('motion/react', () => {
  const passthrough = (tag: string) => {
    const Component = ({ children, initial, animate, exit, transition, ...rest }: Record<string, unknown>) => {
      void initial; void animate; void exit; void transition;
      const El = tag as unknown as React.ElementType;
      return <El {...rest}>{children as React.ReactNode}</El>;
    };
    return Component;
  };
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useReducedMotion: () => true,
    motion: new Proxy({}, { get: (_t, tag: string) => passthrough(tag) }),
  };
});
vi.mock('@/components/onboarding/useOnboardingData', () => ({
  useRegionTeaser: () => ({ status: 'error' }),
  useCityTeaser: () => ({ status: 'error' }),
}));
vi.mock('@/components/providers/PwaOnboardingProvider', () => ({
  usePwaOnboarding: () => ({ openInstallGuide: () => {}, setAutoOpenSuspended: () => {} }),
}));
vi.mock('@/lib/auth/useAuthSession', () => ({
  useAuthSession: () => ({ user: env.user, email: env.user ? 'a@b.test' : null, loading: false }),
}));
vi.mock('@/lib/auth/use-oauth-sign-in', () => ({ useOAuthSignIn: () => ({ signIn: vi.fn(), status: 'idle', isBusy: false }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => null }));
vi.mock('@/lib/pwa/ios-detect', () => ({ canUsePushHere: () => env.push }));
vi.mock('@/components/listings/FeedSearching', () => ({ FeedSearching: () => null }));
vi.mock('@/components/listings/ListingPhoto', () => ({ ListingPhoto: () => null }));
vi.mock('@/components/shell/CompactLocaleChip', () => ({ CompactLocaleChip: () => null }));
vi.mock('@/components/onboarding/EmailCodeSignIn', () => ({
  EmailCodeSignIn: ({ emailRedirectTo, onBeforeSend }: { emailRedirectTo: string; onBeforeSend?: () => void }) => {
    env.emailRedirects.push(emailRedirectTo);
    env.beforeEmail = onBeforeSend;
    return null;
  },
}));

const screen = () => document.body.querySelector('[data-testid="onboarding-overlay"]')?.getAttribute('data-screen');
const byTestId = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);

let batches: FunnelMove[][];
let checkout: () => Response;
let subscription: { signedIn: boolean; active: boolean };
let assign: ReturnType<typeof vi.fn>;
let mode: FunnelMode;
const realLocation = window.location;

const moves = () => batches.flat();

function useMode(next: FunnelMode) {
  mode = next;
  vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', next === 'free' ? 'true' : '');
  vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', next === 'paid' ? 'true' : '');
}

async function visibility(value: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { value, configurable: true });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function open(language: AppLanguage = 'en', onFinish = vi.fn()) {
  await render(<OnboardingFlow onFinish={onFinish} />, language);
  await flush();
  return onFinish;
}

/** Answers whatever the current step asks for and presses its forward button. */
async function next() {
  const at = screen();
  if (at === 'interests' || at === 'mobility') await click(document.body.querySelector('[role="checkbox"]'));
  if (at === 'city') await click(document.body.querySelector('[role="radio"]'));
  if (at === 'preview') return click(byTestId('preview-save'));
  if (at === 'account') return click(byTestId('account-continue'));
  if (at === 'alerts') return click([...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Not now'));
  return click(byTestId('onboarding-continue'));
}

async function walkTo(target: string) {
  for (let i = 0; i < 20 && screen() !== target; i += 1) await next();
  expect(screen()).toBe(target);
}

const saveResume = (at: string, savedAt = Date.now()) =>
  localStorage.setItem(
    ONBOARDING_RESUME_STORAGE_KEY,
    JSON.stringify({ savedAt, screen: at, city: 'venice', interests: ['books'], mobility: 'bike', radiusKm: 5, locationGranted: false }),
  );

beforeEach(() => {
  batches = [];
  env.user = null;
  env.push = true;
  env.emailRedirects.length = 0;
  subscription = { signedIn: false, active: false };
  checkout = () => jsonResponse(503, {});
  assign = vi.fn();
  vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'production');
  useMode('free');
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === FUNNEL_ENDPOINT) {
      const body = JSON.parse(init?.body as string) as { mode: FunnelMode; moves: FunnelMove[] };
      expect(body.mode).toBe(mode);
      expect(areFunnelMovesValid(body.mode, body.moves), JSON.stringify(body.moves)).toBe(true);
      batches.push(body.moves);
      return new Response(null, { status: 204 });
    }
    if (url === '/api/subscription') return jsonResponse(200, subscription);
    if (url === '/api/stripe/checkout') return checkout();
    throw new Error(`unexpected request ${url}`);
  }));
});
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'doNotTrack');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** The page as a new document that the browser loaded this way. */
const loadedBy = (type: 'reload' | 'back_forward') =>
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry]);

/** The same tab loaded again: component state is gone, browser storage is not. */
async function reload() {
  const stored = { ...localStorage };
  await visibility('hidden');
  await cleanup();
  Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value));
  await visibility('visible');
  loadedBy('reload');
  await open();
}

/** jsdom cannot navigate; everything else on location stays real. */
function stubNavigation() {
  vi.stubGlobal('location', {
    get href() { return realLocation.href; },
    get search() { return realLocation.search; },
    get origin() { return realLocation.origin; },
    get pathname() { return realLocation.pathname; },
    assign,
  });
}

describe('free flow', () => {
  it('sends nothing while the page is open, then the steps so far when it is hidden, once', async () => {
    await open();
    await next();
    expect(batches).toEqual([]);
    await visibility('hidden');
    await visibility('visible');
    await visibility('hidden');
    expect(batches).toEqual([[['start', 'hook'], ['hook', 'how']]]);
  });

  it('Skip is a direct move to the preview, and Back adds nothing', async () => {
    await open();
    await next();
    await click(document.body.querySelector('button[aria-label]')); // Back
    expect(screen()).toBe('hook');
    await click([...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Skip'));
    expect(screen()).toBe('preview');
    await visibility('hidden');
    expect(moves()).toEqual([['start', 'hook'], ['hook', 'how'], ['how', 'preview']]);
  });

  it('"Not now" on the account step ends as finished_guest', async () => {
    const onFinish = await open('zh');
    await walkTo('account');
    await click(byTestId('account-skip'));
    await flush();
    expect(onFinish).toHaveBeenCalled();
    expect(batches).toHaveLength(1);
    expect(moves().at(-1)).toEqual(['account', 'finished_guest']);
    await visibility('hidden');
    expect(batches).toHaveLength(1);
  });

  it('Italian passes over contact and ends as finished', async () => {
    env.user = { id: 'u1' };
    await open('it');
    await walkTo('alerts');
    await visibility('hidden');
    expect(moves()).toContainEqual(['favorites', 'trust']);
    expect(moves().flat()).not.toContain('contact');
    await click([...document.body.querySelectorAll('footer button')].at(-1));
    await flush();
    expect(batches.at(-1)).toEqual([['alerts', 'finished']]);
  });

  it('a browser without push goes from account straight to the end', async () => {
    env.user = { id: 'u1' };
    env.push = false;
    await open();
    await walkTo('account');
    await next();
    await flush();
    expect(moves().at(-1)).toEqual(['account', 'finished']);
  });

  it('back from Google: no new start, continues from account', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('account');
    env.user = { id: 'u1' };
    await open();
    expect(screen()).toBe('account');
    await visibility('hidden');
    expect(batches).toEqual([]);
    await visibility('visible');
    await next();
    await visibility('hidden');
    expect(moves()).toEqual([['account', 'alerts']]);
  });

  it('emailed link in another browser: the screens restart but only moves past account count', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    env.user = { id: 'u1' };
    await open();
    expect(screen()).toBe('hook');
    await walkTo('account');
    await visibility('hidden');
    expect(batches).toEqual([]);
    await visibility('visible');
    await next();
    await next();
    await flush();
    expect(moves()).toEqual([['account', 'alerts'], ['alerts', 'finished']]);
  });

  it('emailed link in a new tab: continues from account with the answers', async () => {
    env.user = { id: 'u1' };
    saveResume('account');
    window.history.replaceState(null, '', '/?onboarding=resume');
    await open();
    expect(screen()).toBe('account');
    await next();
    await next();
    await flush();
    expect(moves()).toEqual([['account', 'alerts'], ['alerts', 'finished']]);
    expect(JSON.parse(localStorage.getItem(FILTER_PREFS_STORAGE_KEY)!)).toMatchObject({ city: 'venice', categories: ['libri-riviste'], radiusKm: 5 });
    expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBeNull();
  });

  it('a reload before Continue keeps the step and counts it once', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('account');
    env.user = { id: 'u1' };
    await open();
    await reload();
    expect(screen()).toBe('account');
    await next();
    await next();
    await flush();
    expect(moves()).toEqual([['account', 'alerts'], ['alerts', 'finished']]);
  });

  it.each([[false], [true]])('a reload past the account step stays there and counts nothing twice (Back first: %s)', async (back) => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('account');
    env.user = { id: 'u1' };
    await open();
    await next();
    if (back) await click(document.body.querySelector('button[aria-label]'));
    expect(screen()).toBe(back ? 'account' : 'alerts');
    await reload();
    expect(screen()).toBe('alerts');
    await next();
    await flush();
    expect(moves()).toEqual([['account', 'alerts'], ['alerts', 'finished']]);
  });

  it('an answer changed after going Back survives a reload before the account step', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('account');
    env.user = { id: 'u1' };
    await open();
    await next();
    for (const step of ['account', 'preview', 'city']) {
      await click(document.body.querySelector('button[aria-label]'));
      expect(screen()).toBe(step);
    }
    await click([...document.body.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.includes('Verona')));
    await click(byTestId('onboarding-continue'));
    await reload();
    expect(screen()).toBe('alerts');
    await next();
    await flush();
    expect(JSON.parse(localStorage.getItem(FILTER_PREFS_STORAGE_KEY)!).city).toBe('verona');
  });

  it("a run that started on its own does not overwrite another tab's saved answers", async () => {
    await open();
    saveResume('account'); // the other tab leaves to sign in
    await next();
    expect(JSON.parse(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)!)).toMatchObject({ screen: 'account', city: 'venice' });
  });

  it('expired answers restart the screens, and that run counts from account only', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('account', Date.now() - RESUME_TTL_MS - 1);
    await open();
    expect(screen()).toBe('hook');
    expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBeNull();
    await visibility('hidden');
    expect(moves()).toEqual([]);
  });

  it('a second tab that is still open does not save the answers again after the flow finished', async () => {
    env.user = { id: 'u1' };
    saveResume('account');
    await open();
    localStorage.removeItem(ONBOARDING_RESUME_STORAGE_KEY); // the other tab finished
    await next();
    expect(screen()).toBe('alerts');
    expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBeNull();
  });

  it('a reload while signing in continues from account without a new start', async () => {
    saveResume('account');
    loadedBy('reload');
    env.user = { id: 'u1' };
    await open();
    expect(screen()).toBe('account');
    await next();
    await visibility('hidden');
    expect(moves()).toEqual([['account', 'alerts']]);
  });

  it('the flow still finishes when every counting request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const onFinish = await open();
    await visibility('hidden');
    await visibility('visible');
    await walkTo('account');
    await click(byTestId('account-skip'));
    await flush();
    expect(onFinish).toHaveBeenCalled();
  });

  it('sends what is left when the flow is taken off the page', async () => {
    await open();
    await cleanup();
    expect(moves()).toEqual([['start', 'hook']]);
  });

  it.each<[string, () => void]>([
    ['the flag off', () => vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', '')],
    ['a Preview build', () => vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'preview')],
    ['?onboarding=1', () => window.history.replaceState(null, '', '/?onboarding=1')],
  ])('sends nothing with %s', async (_name, arrange) => {
    arrange();
    await open();
    await walkTo('account');
    await visibility('hidden');
    await click(byTestId('account-skip'));
    await flush();
    expect(batches).toEqual([]);
  });
});

describe('paid flow', () => {
  beforeEach(() => useMode('paid'));

  async function openPaywall() {
    await open();
    await click([...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Skip'));
    await click(byTestId('preview-see-plans'));
    await flush();
    expect(screen()).toBe('paywall');
  }
  const TO_PAYWALL = [['start', 'hook'], ['hook', 'preview'], ['preview', 'paywall']];

  it('the close button counts as leaving at the paywall', async () => {
    await openPaywall();
    await click(byTestId('paywall-close'));
    await flush();
    expect(moves()).toEqual([...TO_PAYWALL, ['paywall', 'paywall_closed']]);
  });

  it('Escape does too', async () => {
    await openPaywall();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    await flush();
    expect(moves()).toEqual([...TO_PAYWALL, ['paywall', 'paywall_closed']]);
  });

  it('so does continuing from a notice screen', async () => {
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    await click(byTestId('paywall-coming-soon-continue'));
    await flush();
    expect(moves()).toEqual([...TO_PAYWALL, ['paywall', 'paywall_closed']]);
  });

  it('a failed checkout is not an end', async () => {
    checkout = () => jsonResponse(502, {});
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    await visibility('hidden');
    expect(moves()).toEqual(TO_PAYWALL);
  });

  it('checkout is final: closing the paywall after Back from Stripe sends nothing more', async () => {
    stubNavigation();
    checkout = () => jsonResponse(200, { url: 'https://checkout.stripe.test/c/1' });
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    expect(assign).toHaveBeenCalledWith('https://checkout.stripe.test/c/1');
    expect(moves()).toEqual([...TO_PAYWALL, ['paywall', 'checkout']]);
    const sent = batches.length;
    await visibility('hidden');
    await visibility('visible');
    await click(byTestId('paywall-close'));
    await flush();
    await visibility('hidden');
    expect(batches).toHaveLength(sent);
  });

  it('back from Google at the paywall continues from the paywall', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('paywall');
    await open();
    expect(screen()).toBe('paywall');
    await click(byTestId('paywall-close'));
    await flush();
    expect(moves()).toEqual([['paywall', 'paywall_closed']]);
  });

  it.each(['restored from the back/forward cache', 'loaded again'])('Back from Stripe adds no second end when the page is %s', async (how) => {
    stubNavigation();
    checkout = () => jsonResponse(200, { url: 'https://checkout.stripe.test/c/1' });
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('paywall');
    await open();
    await click(byTestId('paywall-cta'));
    await flush();
    await visibility('hidden');
    if (how === 'loaded again') {
      await cleanup();
      saveResume('paywall'); // cleanup() emptied the storage that a real browser keeps
      loadedBy('back_forward');
      await visibility('visible');
      await open();
    } else {
      await visibility('visible');
      await act(async () => {
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      });
    }
    expect(screen()).toBe('paywall');
    await click(byTestId('paywall-close'));
    await flush();
    await visibility('hidden');
    expect(moves()).toEqual([['paywall', 'checkout']]);
  });

  it('an existing subscriber ends as already_subscribed, on arrival or at checkout', async () => {
    stubNavigation();
    subscription = { signedIn: true, active: true };
    await openPaywall();
    expect(moves()).toEqual([...TO_PAYWALL, ['paywall', 'already_subscribed']]);
    await cleanup();
    batches = [];
    subscription = { signedIn: true, active: false };
    checkout = () => jsonResponse(409, {});
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    expect(moves()).toEqual([...TO_PAYWALL, ['paywall', 'already_subscribed']]);
  });

  it('the feed filters are written on arrival at the paywall, before any checkout', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('paywall');
    await open();
    expect(JSON.parse(localStorage.getItem(FILTER_PREFS_STORAGE_KEY)!)).toMatchObject({ mode: 'city', city: 'venice', categories: ['libri-riviste'], radiusKm: 5 });
  });

  it('asking for the email on the paywall saves the answers again after a sign-out deleted them', async () => {
    checkout = () => jsonResponse(401, {});
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    localStorage.removeItem(ONBOARDING_RESUME_STORAGE_KEY);
    env.beforeEmail?.();
    expect(JSON.parse(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY) ?? 'null')?.screen).toBe('paywall');
  });

  it('nothing is left for an existing subscriber', async () => {
    stubNavigation();
    subscription = { signedIn: true, active: true };
    await openPaywall();
    expect(assign).toHaveBeenCalled();
    expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBeNull();
  });

  it("the paywall's emailed link says where the visitor was, and that tab counts from the paywall", async () => {
    checkout = () => jsonResponse(401, {});
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    const link = new URL(env.emailRedirects.at(-1)!);
    expect(link.pathname).toBe('/auth/callback');
    expect(link.searchParams.get('next')).toBe('/?onboarding=resume&resume_step=paywall');
    await cleanup();
    batches = [];

    window.history.replaceState(null, '', link.searchParams.get('next'));
    await openPaywall();
    await click(byTestId('paywall-close'));
    await flush();
    expect(moves()).toEqual([['paywall', 'paywall_closed']]);
    expect(realLocation.search).toBe('');
  });

  it('a reload at the paywall is not counted, but its emailed link still says where the visitor was', async () => {
    window.history.replaceState(null, '', '/?onboarding=resume');
    saveResume('paywall');
    loadedBy('reload');
    checkout = () => jsonResponse(401, {});
    await open();
    await click(byTestId('paywall-cta'));
    await flush();
    await visibility('hidden');
    expect(moves()).toEqual([]);
    // Otherwise the new tab would count account → paywall a second time.
    expect(new URL(env.emailRedirects.at(-1)!).searchParams.get('next')).toBe('/?onboarding=resume&resume_step=paywall');
  });

  it.each<[string, () => void]>([
    ['the flag off', () => vi.stubEnv('NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED', '')],
    ['Do Not Track', () => void Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true })],
    ['the opt-out', () => void writeFunnelOptOut(true)],
    ['a Preview build', () => vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'preview')],
  ])('with %s the emailed link does not name the step', async (_name, arrange) => {
    arrange();
    checkout = () => jsonResponse(401, {});
    await openPaywall();
    await click(byTestId('paywall-cta'));
    await flush();
    expect(new URL(env.emailRedirects.at(-1)!).searchParams.get('next')).toBe('/?onboarding=resume');
    expect(batches).toEqual([]);
  });

  it.each([['/favorites', '/favorites'], [undefined, '/']])('the locked paywall (return path %s) links back to its own page', async (returnPath, expected) => {
    checkout = () => jsonResponse(401, {});
    await render(<PaywallScreen titleId="t" onFinish={() => {}} source="locked" returnPath={returnPath} />);
    await flush();
    await click(byTestId('paywall-cta'));
    await flush();
    expect(new URL(env.emailRedirects.at(-1)!).searchParams.get('next')).toBe(expected);
  });
});
