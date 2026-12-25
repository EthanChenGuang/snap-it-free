import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { APP_LANGUAGES } from '@/lib/user/locale';
import { getMessages } from '@/messages';
import {
  MARKETING_CONSENT_IS_DRAFT,
  MARKETING_CONSENT_TEXT,
  MARKETING_CONSENT_TEXT_HASHES,
  MARKETING_CONSENT_TEXT_VERSION,
  marketingConsentParts,
} from './consent-text';

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

describe('marketing consent wording', () => {
  // Fails when a text changes: add a new version with its own hashes, never edit an old entry.
  it.each(APP_LANGUAGES)('matches the hash recorded for the current version (%s)', (language) => {
    expect(sha256(MARKETING_CONSENT_TEXT[language])).toBe(MARKETING_CONSENT_TEXT_HASHES[MARKETING_CONSENT_TEXT_VERSION]?.[language]);
  });

  it('has a version the database accepts, named a draft for as long as it is one', () => {
    expect(MARKETING_CONSENT_TEXT_VERSION.length).toBeGreaterThan(0);
    expect(MARKETING_CONSENT_TEXT_VERSION.length).toBeLessThanOrEqual(40);
    expect(MARKETING_CONSENT_TEXT_VERSION.startsWith('draft-')).toBe(MARKETING_CONSENT_IS_DRAFT);
  });

  it('keeps the unapproved draft out of the messages the app shows', () => {
    if (!MARKETING_CONSENT_IS_DRAFT) return;
    for (const language of APP_LANGUAGES) {
      expect(JSON.stringify(getMessages(language))).not.toContain(MARKETING_CONSENT_TEXT[language]);
    }
  });
});

it.each(APP_LANGUAGES)('is shown in two parts that together are the recorded text (%s)', (language) => {
  const [ask, rest] = marketingConsentParts(language);
  expect(rest.length).toBeGreaterThan(0);
  expect(ask).toMatch(/[.。]$/);
  expect(ask + (language === 'zh' ? '' : ' ') + rest).toBe(MARKETING_CONSENT_TEXT[language]);
});
