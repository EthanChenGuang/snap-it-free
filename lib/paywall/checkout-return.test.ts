// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_FILTER_PREFS, readFilterPrefs, writeFilterPrefs } from '@/lib/filter-prefs/storage';
import { ONBOARDING_COMPLETED_STORAGE_KEY } from './gate';
import { INITIAL_ONBOARDING_STATE, ONBOARDING_RESUME_STORAGE_KEY, persistResumeState } from './onboarding-flow';
import {
  checkoutReturnNotice,
  finishOnboardingAfterCheckout,
  parseCheckoutParam,
  urlWithoutCheckoutParam,
} from './checkout-return';

describe('parseCheckoutParam', () => {
  it('accepts the three Stripe return values', () => {
    expect(parseCheckoutParam('?checkout=success')).toBe('success');
    expect(parseCheckoutParam('checkout=pending')).toBe('pending');
    expect(parseCheckoutParam('?checkout=cancel&x=1')).toBe('cancel');
  });

  it('ignores anything else', () => {
    expect(parseCheckoutParam('')).toBeNull();
    expect(parseCheckoutParam('?onboarding=1')).toBeNull();
    expect(parseCheckoutParam('?checkout=ok')).toBeNull();
  });
});

describe('checkoutReturnNotice', () => {
  it.each([
    ['open', 'success', 'success'],
    ['open', 'pending', 'success'],
    ['locked', 'success', 'pending'],
    ['locked', 'pending', 'pending'],
    ['open', 'cancel', null],
    ['locked', 'cancel', null],
    ['open', null, null],
    ['locked', null, null],
  ] as const)('access=%s checkout=%s → %s', (access, checkout, expected) => {
    expect(checkoutReturnNotice(access, checkout)).toBe(expected);
  });
});

describe('urlWithoutCheckoutParam', () => {
  it('drops only the checkout param', () => {
    expect(urlWithoutCheckoutParam('http://localhost:3000/?checkout=success')).toBe('/');
    expect(urlWithoutCheckoutParam('http://localhost:3000/?q=sofa&checkout=pending#top')).toBe('/?q=sofa#top');
  });
});

describe('finishOnboardingAfterCheckout', () => {
  afterEach(() => localStorage.clear());

  it("marks onboarding complete, deletes a saved copy and leaves the feed filters alone: the copy may be someone else's", () => {
    persistResumeState({ ...INITIAL_ONBOARDING_STATE, screen: 'paywall', city: 'padova', interests: ['books'] });
    writeFilterPrefs({ ...DEFAULT_FILTER_PREFS, city: 'verona' });
    finishOnboardingAfterCheckout(localStorage);
    expect(localStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY)).toBe('1');
    expect(localStorage.getItem(ONBOARDING_RESUME_STORAGE_KEY)).toBeNull();
    expect(readFilterPrefs()).toMatchObject({ city: 'verona', categories: [] });
  });
});
