import { isConsumerCityKey, type ConsumerCityKey } from '@/lib/geo/italian-cities';
import { ONBOARDING_INTEREST_KEYS, reconcileInterestSelection } from '@/lib/paywall/onboarding-interests';

/**
 * Snag-modelled onboarding (quick 261028-ob2; weekly/map/favorites added in 261031-ob4 to match
 * Snag's screen set; trust added in 261105-ob6 as the honest stand-in for Snag's testimonial wall):
 * hook → how → weekly → map → favorites → trust → interests → mobility → city →
 * preview → account → alerts → paywall. The account step is a required sign-up (Guang,
 * 2026-10-28), so there is no path to the paywall that skips it. Skip only short-circuits the
 * value-prop run and lands on the personal preview, never past the account gate.
 */
export const INTRO_STEPS = [
  'hook',
  'how',
  'weekly',
  'map',
  'favorites',
  'contact',
  'trust',
  'interests',
  'mobility',
  'city',
  'preview',
  'account',
  'alerts',
] as const;

export type IntroStep = (typeof INTRO_STEPS)[number];
export type OnboardingScreen = IntroStep | 'paywall' | 'done';

/** How far people travel for a free item → the default feed radius. */
export type MobilityKey = 'foot' | 'bike' | 'car';
export const MOBILITY_RADIUS_KM: Record<MobilityKey, number> = { foot: 1, bike: 5, car: 15 };

/** Skip from a value-prop step lands here, never past it. */
export const SKIP_TARGET: OnboardingScreen = 'preview';

/** Default radius when the user never answers the mobility question. */
export const DEFAULT_ONBOARDING_RADIUS_KM = 10;

export type OnboardingState = {
  screen: OnboardingScreen;
  /** A city, or 'all' ("Other": every city, no city filter — Guang 2026-11-08); null until answered. */
  city: ConsumerCityKey | 'all' | null;
  /** Interest keys from onboarding-interests; drives the feed category filter and the preview count. */
  interests: string[];
  mobility: MobilityKey | null;
  radiusKm: number;
  locationGranted: boolean;
  /**
   * False where alerts can't be turned on in this tab (iPhone browser tab, no Push API). The alerts step is
   * then skipped rather than shown as a dead end (Guang, 2026-11-07). Set once from the device; optional so
   * older saved resume states still parse.
   */
  alertsAvailable?: boolean;
  /** False in free onboarding: the flow ends after the last intro step and never reaches the paywall. Default true. */
  withPaywall?: boolean;
  /**
   * False when the app language is not one the contact assistant serves (it): the `contact` step is skipped in
   * both directions, like `alerts` without push. Follows the language chip; optional, default true.
   */
  contactAvailable?: boolean;
};

export type OnboardingAction =
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'skip' }
  | { type: 'selectCity'; city: ConsumerCityKey | 'all' }
  | { type: 'toggleInterest'; interest: string }
  | { type: 'selectMobility'; mobility: MobilityKey }
  | { type: 'grantLocation' }
  | { type: 'goTo'; screen: OnboardingScreen }
  | { type: 'setContactAvailable'; available: boolean }
  | { type: 'resume'; state: OnboardingState }
  | { type: 'finish' };

export const INITIAL_ONBOARDING_STATE: OnboardingState = {
  screen: 'hook',
  city: null,
  interests: [],
  mobility: null,
  radiusKm: DEFAULT_ONBOARDING_RADIUS_KM,
  locationGranted: false,
};

const SCREEN_ORDER: readonly OnboardingScreen[] = [...INTRO_STEPS, 'paywall', 'done'];

export function introStepIndex(screen: OnboardingScreen): number {
  return INTRO_STEPS.indexOf(screen as IntroStep);
}

/** Skip is offered only before the preview (the value moment); after that the flow is linear. */
export function isSkippable(screen: OnboardingScreen): boolean {
  const index = introStepIndex(screen);
  return index >= 0 && index < introStepIndex(SKIP_TARGET);
}

/** Back is hidden on the first step and on the paywall. */
export function canGoBack(screen: OnboardingScreen): boolean {
  const index = SCREEN_ORDER.indexOf(screen);
  return index > 0 && screen !== 'paywall' && screen !== 'done';
}

/**
 * Whether the generic footer Continue may advance. The city, interests and mobility steps each
 * require an answer; account/alerts/preview render their own controls, so they are never gated here.
 */
export function canAdvance(state: OnboardingState): boolean {
  switch (state.screen) {
    case 'city':
      return state.city !== null;
    case 'interests':
      return state.interests.length > 0;
    case 'mobility':
      return state.mobility !== null;
    default:
      return true;
  }
}

type ShiftOptions = { alertsAvailable?: boolean; contactAvailable?: boolean; withPaywall?: boolean };

function isSkipped(screen: OnboardingScreen, { alertsAvailable = true, contactAvailable = true }: ShiftOptions) {
  return (screen === 'alerts' && !alertsAvailable) || (screen === 'contact' && !contactAvailable);
}

function shift(screen: OnboardingScreen, delta: 1 | -1, options: ShiftOptions = {}): OnboardingScreen {
  const index = SCREEN_ORDER.indexOf(screen);
  const next = SCREEN_ORDER[Math.min(Math.max(index + delta, 0), SCREEN_ORDER.length - 1)];
  if (next === 'paywall' && options.withPaywall === false) return 'done';
  return isSkipped(next, options) ? shift(next, delta, options) : next;
}

function shiftOptions(state: OnboardingState): ShiftOptions {
  return {
    alertsAvailable: state.alertsAvailable !== false,
    contactAvailable: state.contactAvailable !== false,
    withPaywall: state.withPaywall !== false,
  };
}

export function onboardingReducer(state: OnboardingState, action: OnboardingAction): OnboardingState {
  if (state.screen === 'done' && action.type !== 'resume') return state;

  switch (action.type) {
    case 'next':
      if (state.screen === 'paywall' || !canAdvance(state)) return state;
      return { ...state, screen: shift(state.screen, 1, shiftOptions(state)) };
    case 'back':
      if (!canGoBack(state.screen)) return state;
      return { ...state, screen: shift(state.screen, -1, shiftOptions(state)) };
    case 'skip':
      if (!isSkippable(state.screen)) return state;
      return { ...state, screen: SKIP_TARGET };
    case 'goTo':
      return { ...state, screen: action.screen === 'paywall' && state.withPaywall === false ? 'done' : action.screen };
    case 'selectCity':
      if (state.screen !== 'city') return state;
      return { ...state, city: action.city };
    case 'toggleInterest':
      if (state.screen !== 'interests') return state;
      return { ...state, interests: reconcileInterestSelection(state.interests, action.interest) };
    case 'selectMobility':
      if (state.screen !== 'mobility') return state;
      return { ...state, mobility: action.mobility, radiusKm: MOBILITY_RADIUS_KM[action.mobility] };
    case 'grantLocation':
      return { ...state, locationGranted: true };
    case 'setContactAvailable':
      return {
        ...state,
        contactAvailable: action.available,
        // Language switched to one without the assistant while on its step: carry on to the next one.
        screen:
          !action.available && state.screen === 'contact'
            ? shift('contact', 1, shiftOptions({ ...state, contactAvailable: false }))
            : state.screen,
      };
    case 'resume':
      // Device capability belongs to this tab, not to the saved answers.
      {
        const saved =
          action.state.screen === 'contact' && state.contactAvailable === false
            ? shift('contact', 1, shiftOptions(state))
            : action.state.screen;
        const screen = saved === 'alerts' && state.alertsAvailable === false ? 'paywall' : saved;
        return {
          ...action.state,
          alertsAvailable: state.alertsAvailable,
          withPaywall: state.withPaywall,
          contactAvailable: state.contactAvailable,
          screen: screen === 'paywall' && state.withPaywall === false ? 'done' : screen,
        };
      }
    case 'finish':
      return { ...state, screen: 'done' };
  }
}

// --- Resume across the account step's OAuth / email redirect -----------------------------------

/**
 * The step and the answers, kept while the visitor is away to sign in. In localStorage because the emailed link
 * opens a new tab; short-lived, and deleted when the flow ends or someone signs out. Raise the suffix when the
 * stored shape changes. Never add anything but the answers.
 */
export const ONBOARDING_RESUME_STORAGE_KEY = 'shoumanwu_onboarding_resume_v3';
export const RESUME_TTL_MS = 60 * 60 * 1000;

type ResumeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): ResumeStorage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined; // Storage blocked: even reading the property throws.
  }
}

export function serializeResumeState(state: OnboardingState, now = Date.now()): string {
  const { screen, city, interests, mobility, locationGranted } = state;
  return JSON.stringify({ savedAt: now, screen, city, interests, mobility, locationGranted });
}

/** Unknown shapes and expired copies return null, unknown answers count as not given. */
export function parseResumeState(raw: string | null, now = Date.now()): OnboardingState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<keyof OnboardingState | 'savedAt', unknown>;
    const age = typeof parsed.savedAt === 'number' ? now - parsed.savedAt : NaN;
    if (!(age >= 0 && age <= RESUME_TTL_MS)) return null;
    if (!SCREEN_ORDER.includes(parsed.screen as OnboardingScreen)) return null;
    const mobility = Object.keys(MOBILITY_RADIUS_KM).find((key) => key === parsed.mobility) as MobilityKey | undefined;
    return {
      screen: parsed.screen as OnboardingScreen,
      city: typeof parsed.city === 'string' && (parsed.city === 'all' || isConsumerCityKey(parsed.city)) ? parsed.city : null,
      interests: Array.isArray(parsed.interests)
        ? parsed.interests.filter((key) => ONBOARDING_INTEREST_KEYS.includes(key))
        : [],
      mobility: mobility ?? null,
      radiusKm: mobility ? MOBILITY_RADIUS_KM[mobility] : DEFAULT_ONBOARDING_RADIUS_KM,
      locationGranted: parsed.locationGranted === true,
    };
  } catch {
    return null;
  }
}

export function persistResumeState(state: OnboardingState, storage = browserStorage()): void {
  try {
    storage?.setItem(ONBOARDING_RESUME_STORAGE_KEY, serializeResumeState(state));
  } catch {
    // Private mode / quota: resume simply won't happen; the flow restarts.
  }
}

/** Deletes a copy that has expired or cannot be read. */
export function readResumeState(storage = browserStorage()): OnboardingState | null {
  try {
    const raw = storage?.getItem(ONBOARDING_RESUME_STORAGE_KEY) ?? null;
    const state = parseResumeState(raw);
    if (raw !== null && !state) clearResumeState(storage);
    return state;
  } catch {
    return null;
  }
}

/**
 * Keeps a saved copy in step with the flow from the account step on. Never creates one, so nothing comes back
 * after another tab finished. The saved step only moves forward: Back and a reload must not repeat a counted step.
 */
export function updateResumeState(state: OnboardingState): void {
  const saved = readResumeState();
  if (!saved) return;
  const further = SCREEN_ORDER.indexOf(saved.screen) > SCREEN_ORDER.indexOf(state.screen);
  persistResumeState(further ? { ...state, screen: saved.screen } : state);
}

export function clearResumeState(storage = browserStorage()): void {
  try {
    storage?.removeItem(ONBOARDING_RESUME_STORAGE_KEY);
  } catch {
    // ignore
  }
}
