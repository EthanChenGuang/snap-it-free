/** The only thing the onboarding counting ever stores, and only if the visitor switches it off. Never sent. */
export const FUNNEL_OPT_OUT_STORAGE_KEY = 'zerodollar_onboarding_count_off';

/** null when storage cannot be read; callers must then not count. */
export function readFunnelOptOut(): boolean | null {
  try {
    return window.localStorage.getItem(FUNNEL_OPT_OUT_STORAGE_KEY) !== null;
  } catch {
    return null;
  }
}

/** Returns false when the choice could not be saved, so the switch can say so. */
export function writeFunnelOptOut(optOut: boolean): boolean {
  try {
    if (optOut) window.localStorage.setItem(FUNNEL_OPT_OUT_STORAGE_KEY, '1');
    else window.localStorage.removeItem(FUNNEL_OPT_OUT_STORAGE_KEY);
  } catch {
    return false;
  }
  return readFunnelOptOut() === optOut;
}
