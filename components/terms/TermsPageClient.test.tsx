import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { TermsPageClient } from './TermsPageClient';

afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanup();
});

describe('TermsPageClient', () => {
  it.each([
    ['en', 'false', 'December 25, 2026'],
    ['en', 'true', 'December 25, 2026'],
    ['it', 'false', '25 dicembre 2026'],
    ['it', 'true', '25 dicembre 2026'],
    ['zh', 'false', '2026年12月25日'],
    ['zh', 'true', '2026年12月25日'],
  ] as const)('has a clickable contact address and the current date (%s, paywall %s)', async (language, paywall, date) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    const page = await render(<TermsPageClient />, language);
    const links = [...page.querySelectorAll('section a')].map((link) => link.getAttribute('href'));
    expect(links).toEqual(['mailto:support@laoxiang.app']);
    expect(page.textContent).toContain(date);
    expect(page.textContent?.includes('Stripe')).toBe(paywall === 'true');
  });
});
