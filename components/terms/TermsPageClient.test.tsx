import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { formatLegalDate, LEGAL_LAST_UPDATED } from '@/lib/legal/last-updated';
import { getMessages } from '@/messages';
import { TermsPageClient } from './TermsPageClient';

afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanup();
});

describe('TermsPageClient', () => {
  it.each([
    ['en', 'false'], ['en', 'true'], ['it', 'false'], ['it', 'true'], ['zh', 'false'], ['zh', 'true'],
  ] as const)('has a clickable contact address and the current date (%s, paywall %s)', async (language, paywall) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    const page = await render(<TermsPageClient />, language);
    const links = [...page.querySelectorAll('section a')].map((link) => link.getAttribute('href'));
    expect(links).toEqual(['mailto:support@laoxiang.app']);
    expect(page.textContent).toContain(getMessages(language).app.title);
    if (language !== 'en') expect(page.textContent).not.toContain('ZeroDollar');
    expect(page.textContent).toContain(formatLegalDate(LEGAL_LAST_UPDATED, language));
    expect(page.textContent?.includes('Stripe')).toBe(paywall === 'true');
  });
});
