import { readFunnelOptOut } from '@/lib/analytics/onboarding-funnel-opt-out';
import {
  ONBOARDING_FORCE_PARAM,
  isOnboardingFlagEnabled,
  isOnboardingResumeParam,
  isPaywallFlagEnabled,
  onboardingResumeStep,
} from '@/lib/paywall/gate';
import { INTRO_STEPS, type OnboardingScreen } from '@/lib/paywall/onboarding-flow';

/**
 * Anonymous daily counters for the onboarding (.planning/quick/261224-onboarding-funnel/PLAN.md, section 4).
 * Counted: a run moved forward from its furthest step to a later one. Never add an identifier, a time,
 * a language, a device detail or an answer here: that would need the visitor's consent.
 */

/** Raise when steps are added, removed or reordered. A new step also needs a migration: 049 lists the steps. */
export const FUNNEL_VERSION = 1;
export const FUNNEL_ENDPOINT = '/api/onboarding/funnel';
export const FUNNEL_MAX_MOVES = 16;

export const FUNNEL_STEPS = [...INTRO_STEPS, 'paywall'] as const;
const FREE_ENDS = ['finished', 'finished_guest'] as const;
const PAID_ENDS = ['paywall_closed', 'checkout', 'already_subscribed'] as const;
export const FUNNEL_ENDS = [...FREE_ENDS, ...PAID_ENDS] as const;

export type FunnelMode = 'free' | 'paid';
export type FunnelStep = (typeof FUNNEL_STEPS)[number];
export type FunnelEnd = (typeof FUNNEL_ENDS)[number];
export type FunnelMove = [from: string, to: string];

// Read as a literal so Next.js inlines it at build time.
export function isFunnelFlagEnabled(
  value: string | undefined = process.env.NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED,
): boolean {
  return value === 'true';
}

/** The mode this build runs onboarding in; null when it does not run at all. */
export function funnelMode(
  onboardingEnabled: boolean = isOnboardingFlagEnabled(),
  paywallEnabled: boolean = isPaywallFlagEnabled(),
): FunnelMode | null {
  if (paywallEnabled) return 'paid';
  return onboardingEnabled ? 'free' : null;
}

const ORDER: readonly string[] = ['start', ...FUNNEL_STEPS, ...FUNNEL_ENDS];
const includes = (list: readonly string[], value: string) => list.includes(value);

/** Same rules as the constraints in migration 049. */
export function isFunnelMoveAllowed(mode: FunnelMode, from: string, to: string): boolean {
  if (!includes(ORDER, from) || includes(FUNNEL_ENDS, from)) return false;
  if (ORDER.indexOf(to) <= ORDER.indexOf(from)) return false;
  if ((from === 'start') !== (to === 'hook')) return false;
  if (includes(FREE_ENDS, to)) return mode === 'free' && (from === 'account' || from === 'alerts');
  if (includes(PAID_ENDS, to)) return mode === 'paid' && from === 'paywall';
  return mode === 'paid' || to !== 'paywall';
}

/** One batch: 1 to 16 allowed moves, each starting where the previous one ended. */
export function areFunnelMovesValid(mode: FunnelMode, moves: readonly FunnelMove[]): boolean {
  if (moves.length < 1 || moves.length > FUNNEL_MAX_MOVES) return false;
  return moves.every(
    ([from, to], index) => isFunnelMoveAllowed(mode, from, to) && (index === 0 || moves[index - 1][1] === from),
  );
}

export type FunnelRun = {
  /** The visitor sees this step. Counts only when it is further than any step before. */
  reach: (step: FunnelStep) => void;
  /** The run is over. Final: nothing is counted after it, even if Back restores the page from Stripe. */
  end: (end: FunnelEnd) => void;
  /** Sends the moves not sent yet. */
  flush: () => void;
};

type FunnelRunOptions = {
  mode: FunnelMode;
  from: 'start' | FunnelStep;
  /** Asked again on every move and send. One "no" stops this run for good and drops its unsent moves. */
  mayCount: () => boolean;
  send: (moves: FunnelMove[]) => void;
};

/** One opening of the flow. Lives in memory only. */
export function createFunnelRun({ mode, from, mayCount, send }: FunnelRunOptions): FunnelRun {
  let furthest: string = from;
  let unsent: FunnelMove[] = [];
  let over = false;

  const record = (to: string) => {
    if (over || !isFunnelMoveAllowed(mode, furthest, to)) return;
    if (!mayCount()) {
      over = true;
      unsent = [];
      return;
    }
    unsent.push([furthest, to]);
    furthest = to;
  };
  const flush = () => {
    if (unsent.length === 0) return;
    const moves = unsent;
    unsent = [];
    if (mayCount()) send(moves);
    else over = true;
  };

  return {
    reach: record,
    end: (value) => {
      record(value);
      over = true;
      flush();
    },
    flush,
  };
}

function hasPrivacySignal(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
}

function mayCountHere(): boolean {
  return !hasPrivacySignal() && readFunnelOptOut() === false;
}

/** Not `sendBeacon`: it would attach the sign-in cookie. A failed send is ignored. */
function sendMoves(mode: FunnelMode, moves: FunnelMove[]): void {
  try {
    void fetch(FUNNEL_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ v: FUNNEL_VERSION, mode, moves }),
      keepalive: true,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    }).catch(() => {});
  } catch {
    // Counting must never affect the flow.
  }
}

function wasReloadedOrRevisited(): boolean {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return entry?.type === 'reload' || entry?.type === 'back_forward';
}

/** The mode to count this visit in, or null: flag off, not production, a test visit, an opt-out or a privacy signal. */
export function countableMode(search: string): FunnelMode | null {
  if (!isFunnelFlagEnabled() || process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production') return null;
  // `?onboarding=1` is testing.
  if (new URLSearchParams(search).get(ONBOARDING_FORCE_PARAM) === '1') return null;
  const mode = funnelMode();
  return mode && mayCountHere() ? mode : null;
}

/**
 * Starts counting this opening of the flow, or returns null when it must not be counted.
 * `savedScreen` is the step the flow resumes at, if any.
 */
export function startFunnelRun({
  search,
  savedScreen,
}: {
  search: string;
  savedScreen: OnboardingScreen | null;
}): FunnelRun | null {
  const mode = countableMode(search);
  if (!mode) return null;

  // The resume address stays until the flow ends, so loading it again would count the same steps twice. A saved
  // `account` or `alerts` is safe: it moves on with the visitor, and is deleted when the flow ends. A saved
  // `paywall` is not: the visitor may already have been counted as leaving for Stripe.
  const keepsPlace = savedScreen === 'account' || savedScreen === 'alerts';
  if (isOnboardingResumeParam(search) && !keepsPlace && wasReloadedOrRevisited()) return null;

  let from: 'start' | FunnelStep = 'start';
  if (savedScreen) {
    // Saved by a paid build and resumed in a free one: the flow closes at once, there is no run to count.
    if (savedScreen === 'done' || (savedScreen === 'paywall' && mode === 'free')) return null;
    from = savedScreen;
  } else {
    // The emailed link was opened in another browser, or too late: the screens restart, but this run was already counted.
    const resumed = onboardingResumeStep(search);
    if (resumed) from = resumed === 'paywall' && mode === 'paid' ? 'paywall' : 'account';
  }
  return createFunnelRun({ mode, from, mayCount: mayCountHere, send: (moves) => sendMoves(mode, moves) });
}
