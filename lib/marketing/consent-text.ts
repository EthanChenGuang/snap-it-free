import type { AppLanguage } from '@/lib/settings/preferences';

/**
 * DRAFT: the owner approved the wording on 2026-12-25, a lawyer has not checked it. Shown only behind the flag in
 * lib/marketing/choice.ts, and nobody can be recorded as agreeing to it (lib/marketing/consent.ts).
 * Wording of the marketing email consent (.planning/quick/261224-onboarding-funnel/PLAN.md, section 7).
 * A consent record names the version, so the exact words a person agreed to can be proven later.
 *
 * To change a word: add a new version with its hashes below, never edit or remove an old entry.
 * After the lawyer's answer: set MARKETING_CONSENT_IS_DRAFT to false and give the approved text a version without "draft-".
 */
export const MARKETING_CONSENT_IS_DRAFT: boolean = true;

export const MARKETING_CONSENT_TEXT_VERSION: string = 'draft-1';

export const MARKETING_CONSENT_TEXT: Record<AppLanguage, string> = {
  en: 'Send me occasional emails about ZeroDollar: new features and offers. Optional. I can stop at any time in Settings.',
  it: 'Inviatemi ogni tanto email su ZeroEuro: novità e offerte. Facoltativo. Posso smettere in qualsiasi momento dalle Impostazioni.',
  zh: '偶尔给我发送零元购的邮件（新功能和优惠）。可不选，随时可以在设置里关闭。',
};

/** The screens show the first sentence larger than the rest; together the two parts are the recorded text. */
export function marketingConsentParts(language: AppLanguage): [ask: string, rest: string] {
  const text = MARKETING_CONSENT_TEXT[language];
  const end = text.search(/\. |。/) + 1;
  return [text.slice(0, end), text.slice(end).trimStart()];
}

/** SHA-256 of the UTF-8 text, per version and language. */
export const MARKETING_CONSENT_TEXT_HASHES: Record<string, Record<AppLanguage, string>> = {
  'draft-1': {
    en: 'cdebb36185165b7f94485eaaeb77155974303d63307cb77d1de642c13bb12b20',
    it: 'fbf7ffeeff3f2e385e3207ff21381000328621016b685fffcea8f33997741527',
    zh: '35daf572ce16c2bf8c35df92d12215e09b8ade61c49d764a84b868a98ee4c5ec',
  },
};
