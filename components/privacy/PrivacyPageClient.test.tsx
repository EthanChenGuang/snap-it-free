import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/components/test/render';
import { PrivacyPageClient } from './PrivacyPageClient';

afterEach(async () => {
  vi.unstubAllEnvs();
  await cleanup();
});

describe('PrivacyPageClient', () => {
  it.each([
    ['en', 'false', 'December 24, 2026'],
    ['en', 'true', 'December 24, 2026'],
    ['it', 'false', '24 dicembre 2026'],
    ['it', 'true', '24 dicembre 2026'],
    ['zh', 'false', '2026年12月24日'],
    ['zh', 'true', '2026年12月24日'],
  ] as const)('names Google (Gemini API) as the translation provider (%s, paywall %s)', async (language, paywall, date) => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', paywall);
    await render(<PrivacyPageClient />, language);
    const text = document.body.textContent ?? '';
    expect(text).toContain('Google (Gemini API)');
    expect(text).toContain('https://ai.google.dev/gemini-api/terms');
    expect(text).toContain('Supabase');
    expect(text.includes('Stripe')).toBe(paywall === 'true');
    expect(text).toContain(date);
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
});
