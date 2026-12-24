import { markOnboardingCompleted, type ListingAccess } from './gate';
import { clearResumeState } from './onboarding-flow';

export type CheckoutParam = 'success' | 'pending' | 'cancel' | null;

export type CheckoutReturnNotice = 'success' | 'pending';

/** Stripe sends the user home with `?checkout=success|pending|cancel`. Anything else is ignored. */
export function parseCheckoutParam(search: string): CheckoutParam {
  const value = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('checkout');
  if (value === 'success' || value === 'pending' || value === 'cancel') return value;
  return null;
}

/** Paid, even if the subscription is not active yet. */
export function isPaidCheckoutReturn(search: string): boolean {
  const checkout = parseCheckoutParam(search);
  return checkout === 'success' || checkout === 'pending';
}

/**
 * What to show after Checkout returns.
 * Unlocked → "You're in" (the feed is actually open, even if the return route said pending).
 * Locked → keep the existing "activation can take a minute" notice. Never toast success while locked.
 * Cancel is a no-op.
 */
export function checkoutReturnNotice(
  access: ListingAccess,
  checkout: CheckoutParam,
): CheckoutReturnNotice | null {
  if (checkout !== 'success' && checkout !== 'pending') return null;
  return access === 'open' ? 'success' : 'pending';
}

export function urlWithoutCheckoutParam(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('checkout');
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The onboarding paywall already wrote its answers to the feed filters. They are not applied again here: this
 * checkout may have started on the locked feed, by another person than the one who left the saved copy.
 */
export function finishOnboardingAfterCheckout(storage: Storage): void {
  markOnboardingCompleted(storage);
  clearResumeState();
}
