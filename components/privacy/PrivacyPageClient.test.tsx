import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { formatLegalDate, LEGAL_LAST_UPDATED } from '@/lib/legal/last-updated';
import { getMessages } from '@/messages';
import { PrivacyPageClient } from './PrivacyPageClient';

afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanup();
});

describe('PrivacyPageClient', () => {
  it.each([
    ['en', 'false'], ['en', 'true'], ['it', 'false'], ['it', 'true'], ['zh', 'false'], ['zh', 'true'],
  ] as const)('names Google (Gemini API) as the translation provider (%s, paywall %s)', async (language, paywall) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    await render(<PrivacyPageClient />, language);
    const text = document.body.textContent ?? '';
    expect(text).toContain('Google (Gemini API)');
    expect(text).toContain('https://ai.google.dev/gemini-api/terms');
    expect(text).toContain('Supabase');
    expect(text.includes('Stripe')).toBe(paywall === 'true');
    expect(text).toContain(formatLegalDate(LEGAL_LAST_UPDATED, language));
  });

  it.each([
    ['en', 'false', 'If you post a listing, we also send its title, category and first photo to Google (Gemini API)'],
    ['en', 'true', 'If you post a listing, we also send its title, category and first photo to Google (Gemini API)'],
    ['it', 'false', 'Se pubblichi un annuncio, inviamo a Google (Gemini API)'],
    ['it', 'true', 'Se pubblichi un annuncio, inviamo a Google (Gemini API)'],
    ['zh', 'false', '如果你发布物品，我们还会把标题、分类和第一张照片发送给 Google (Gemini API)'],
    ['zh', 'true', '如果你发布物品，我们还会把标题、分类和第一张照片发送给 Google (Gemini API)'],
  ] as const)('says that listings users post are rated by Google (%s, paywall %s)', async (language, paywall, sentence) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    await render(<PrivacyPageClient />, language);
    expect(document.body.textContent).toContain(sentence);
  });

  const cases = (['en', 'it', 'zh'] as const).flatMap((language) =>
    (['false', 'true'] as const).map((paywall) => [language, paywall] as const),
  );

  it.each(cases)('names every service that receives data (%s, paywall %s)', async (language, paywall) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    await render(<PrivacyPageClient />, language);
    const text = document.body.textContent ?? '';
    for (const service of [
      'Supabase', 'Vercel', 'Resend', 'OpenRouter', 'OpenStreetMap (Nominatim)', 'OpenFreeMap', 'Subito',
    ]) {
      expect(text).toContain(service);
    }
    expect(text).not.toMatch(/Google Fonts|Vinted/);
  });

  it.each(cases)('has clickable addresses for us, the Garante and the Gemini terms (%s, paywall %s)', async (language, paywall) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    const page = await render(<PrivacyPageClient />, language);
    const links = [...page.querySelectorAll('section a')].map((link) => [link.getAttribute('href'), link.textContent]);
    expect(links).toEqual([
      ['https://ai.google.dev/gemini-api/terms', 'https://ai.google.dev/gemini-api/terms'],
      ['https://www.garanteprivacy.it', 'https://www.garanteprivacy.it'],
      ['mailto:support@laoxiang.app', 'support@laoxiang.app'],
    ]);
  });

  it.each(cases)('describes payments only when the paywall is on (%s, paywall %s)', async (language, paywall) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    const page = await render(<PrivacyPageClient />, language);
    const { privacy } = getMessages(language);
    const paid = paywall === 'true';
    const titles = [...page.querySelectorAll('h2')].map((title) => title.textContent);
    expect(titles.includes(privacy.paymentsTitle)).toBe(paid);
    expect(page.textContent).toContain(paid ? privacy.retentionBodyPaid : privacy.retentionBody);
  });

  it('has the same number of paragraphs in every language', () => {
    const counts = (['en', 'it', 'zh'] as const).map((language) =>
      Object.entries(getMessages(language).privacy).map(([key, body]) => [key, Array.isArray(body) ? body.length : 1]),
    );
    expect(counts[1]).toEqual(counts[0]);
    expect(counts[2]).toEqual(counts[0]);
  });

  it.each([
    ['en', ['after we last saw them there', 'contains your account ID', 'decided not to show', 'seen the introduction', 'For each sign-in we also store your IP address']],
    ['it', ['ultima volta che li abbiamo visti', 'contiene l’ID del tuo account', 'deciso di non mostrare', 'visto l’introduzione', 'Per ogni accesso conserviamo anche il tuo indirizzo IP']],
    ['zh', ['最后一次在原网站看到', '包含你的账户 ID', '决定不展示', '看过新手引导', '每次登录时，我们还会保存你的 IP 地址']],
  ] as const)('states the facts found in review (%s)', async (language, facts) => {
    await render(<PrivacyPageClient />, language);
    for (const fact of facts) expect(document.body.textContent).toContain(fact);
    expect(document.body.textContent).not.toContain('中文联系助手');
    expect(document.body.textContent).toContain(getMessages(language).app.title);
    if (language !== 'en') expect(document.body.textContent).not.toContain('ZeroDollar');
  });
});
