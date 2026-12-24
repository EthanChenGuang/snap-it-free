import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, flush, render } from '@/components/test/render';
import { FILTER_PREFS_STORAGE_KEY } from '@/lib/filter-prefs/storage';
import { ONBOARDING_COMPLETED_STORAGE_KEY, markOnboardingCompleted } from '@/lib/paywall/gate';
import { ONBOARDING_RESUME_STORAGE_KEY } from '@/lib/paywall/onboarding-flow';
import { click } from '@/components/test/render';
import { OnboardingGate } from './OnboardingGate';

const auth = vi.hoisted(() => ({ user: null as null | { id: string }, loading: false }));
vi.mock('@/lib/auth/useAuthSession', () => ({ useAuthSession: () => ({ user: auth.user, email: null, loading: auth.loading }) }));
vi.mock('@/components/providers/PwaOnboardingProvider', () => ({ usePwaOnboarding: () => ({ setAutoOpenSuspended: () => {} }) }));
// The stub finishes like the real flow: marks onboarding completed, then calls onFinish.
vi.mock('next/dynamic', () => ({
  default: () =>
    function FlowStub({ onFinish }: { onFinish: () => void }) {
      return (
        <button
          data-testid="flow"
          onClick={() => {
            markOnboardingCompleted(window.localStorage);
            onFinish();
          }}
        />
      );
    },
}));

const flow = () => document.body.querySelector('[data-testid="flow"]');
const completed = () => localStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY);

async function mount(everyVisit = false) {
  await render(<OnboardingGate everyVisit={everyVisit} />, 'zh');
  await flush();
}

beforeEach(() => {
  auth.user = null;
  auth.loading = false;
  window.history.replaceState(null, '', '/');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanup();
  localStorage.clear();
});

describe.each([
  ['free mode', { onboarding: 'true', paywall: '' }, true],
  ['paid mode', { onboarding: '', paywall: 'true' }, false],
])('OnboardingGate in %s', (_name, env, free) => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', env.onboarding);
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', env.paywall);
  });

  it('opens for a first-time visitor (no session, no saved filters)', async () => {
    await mount();
    expect(flow()).not.toBeNull();
  });

  it(free ? 'skips for a signed-in user and marks onboarding completed' : 'still opens for a signed-in user', async () => {
    auth.user = { id: 'u1' };
    await mount();
    expect(flow() === null).toBe(free);
    expect(completed()).toBe(free ? '1' : null);
  });

  it(free ? 'skips when the browser has saved feed filters' : 'still opens with saved feed filters', async () => {
    localStorage.setItem(FILTER_PREFS_STORAGE_KEY, JSON.stringify({ mode: 'city', city: 'milan' }));
    await mount();
    expect(flow() === null).toBe(free);
    expect(completed()).toBe(free ? '1' : null);
  });

  it('?onboarding=1 still forces the flow for a signed-in user', async () => {
    auth.user = { id: 'u1' };
    window.history.replaceState(null, '', '/?onboarding=1');
    await mount();
    expect(flow()).not.toBeNull();
  });
});

describe.each([
  ['free mode', { onboarding: 'true', paywall: '' }],
  ['paid mode', { onboarding: '', paywall: 'true' }],
])('the resume address in %s', (_name, env) => {
  const copy = (savedAt: number) =>
    localStorage.setItem(ONBOARDING_RESUME_STORAGE_KEY, JSON.stringify({ savedAt, screen: 'account', city: 'venice', interests: [] }));
  const address = () => window.location.pathname + window.location.search;

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', env.onboarding);
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', env.paywall);
    window.history.replaceState(null, '', '/?onboarding=resume&resume_step=paywall&code=x');
  });

  it.each([
    ['no copy', () => {}],
    ['an expired copy', () => copy(0)],
  ])('does not reopen a completed flow with %s, and loses only its own parameters', async (_copy, save) => {
    markOnboardingCompleted(localStorage);
    save();
    await mount();
    expect(flow()).toBeNull();
    expect(address()).toBe('/?code=x');
  });

  it.each([
    ['no copy (expired, or another browser)', () => {}],
    ['a live copy', () => copy(Date.now())],
  ])('opens an unfinished flow with %s, also when signed in with saved filters', async (_copy, save) => {
    auth.user = { id: 'u1' };
    localStorage.setItem(FILTER_PREFS_STORAGE_KEY, JSON.stringify({ mode: 'city', city: 'milan' }));
    save();
    await mount();
    expect(flow()).not.toBeNull();
    expect(address()).toContain('onboarding=resume');
  });

  it('continues a flow that was started again after completion', async () => {
    markOnboardingCompleted(localStorage);
    copy(Date.now());
    await mount();
    expect(flow()).not.toBeNull();
  });

  it('?onboarding=1 still forces a completed flow', async () => {
    markOnboardingCompleted(localStorage);
    window.history.replaceState(null, '', '/?onboarding=1');
    await mount();
    expect(flow()).not.toBeNull();
    expect(address()).toBe('/?onboarding=1');
  });
});

describe('back from Stripe in paid mode', () => {
  // Like the feed, which is mounted before the gate and tidies the address in its own effect.
  function Feed() {
    useEffect(() => window.history.replaceState(null, '', '/'), []);
    return null;
  }

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', '');
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
  });

  it.each([
    ['success', false],
    ['pending', false],
    ['pending', true],
  ])('checkout=%s leaves the feed uncovered (everyVisit: %s)', async (state, everyVisit) => {
    window.history.replaceState(null, '', `/?checkout=${state}`);
    await render(
      <>
        <Feed />
        <OnboardingGate everyVisit={everyVisit} />
      </>,
      'zh',
    );
    await flush();
    expect(flow()).toBeNull();
  });

  it('a cancelled checkout still opens the unfinished flow', async () => {
    window.history.replaceState(null, '', '/?checkout=cancel');
    await mount();
    expect(flow()).not.toBeNull();
  });
});

describe('saved onboarding answers', () => {
  const answers = (savedAt: number) =>
    localStorage.setItem(ONBOARDING_RESUME_STORAGE_KEY, JSON.stringify({ savedAt, screen: 'account', city: 'venice', interests: ['books'] }));
  const saved = () => localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY);

  describe('in free mode', () => {
    beforeEach(() => {
      vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', 'true');
      vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', '');
      auth.user = { id: 'u1' };
    });

    it('reopen the flow for someone who signed in and reloaded before finishing', async () => {
      answers(Date.now());
      await mount();
      expect(flow()).not.toBeNull();
      expect(completed()).toBeNull();
      expect(saved()).not.toBeNull();
    });

    it('do not reopen it once expired', async () => {
      answers(0);
      await mount();
      expect(flow()).toBeNull();
      expect(completed()).toBe('1');
    });

    it('never reopen it for someone who finished or skipped', async () => {
      markOnboardingCompleted(localStorage);
      answers(Date.now());
      await mount();
      expect(flow()).toBeNull();
    });

    it('are deleted, and the flow stays closed, when the browser has saved feed filters', async () => {
      localStorage.setItem(FILTER_PREFS_STORAGE_KEY, JSON.stringify({ mode: 'city', city: 'milan' }));
      answers(Date.now());
      await mount();
      expect(flow()).toBeNull();
      expect(saved()).toBeNull();
    });
  });

  it('are deleted on the next visit once expired, even when the flow does not open', async () => {
    markOnboardingCompleted(localStorage);
    answers(0);
    await mount();
    expect(flow()).toBeNull();
    expect(saved()).toBeNull();
  });
});

describe('OnboardingGate free mode while the session is loading', () => {
  it('shows nothing until the session state is known, then opens for a guest', async () => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', '');
    auth.loading = true;
    await mount();
    expect(flow()).toBeNull();
    expect(completed()).toBeNull();
  });
});

describe.each([
  ['paid mode', { onboarding: '', paywall: 'true' }],
  ['free mode', { onboarding: 'true', paywall: '' }],
])('OnboardingGate finishing in %s', (_name, env) => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ONBOARDING_ENABLED', env.onboarding);
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', env.paywall);
  });

  it('closes the overlay and writes the completed flag', async () => {
    await mount();
    await click(flow());
    await flush();
    expect(flow()).toBeNull();
    expect(completed()).toBe('1');
  });

  it('with everyVisit (non-production Preview) it still stays closed after finishing', async () => {
    await mount(true);
    expect(flow()).not.toBeNull();
    await click(flow());
    await flush();
    expect(flow()).toBeNull();
    expect(completed()).toBe('1');
  });
});
