import type { AppLanguage } from '@/lib/settings/preferences';

/** The date on the Privacy and Terms pages, in all languages, free and paid: the day the text goes live. */
export const LEGAL_LAST_UPDATED = '2026-12-25';

const LOCALE: Record<AppLanguage, string> = { en: 'en-US', it: 'it-IT', zh: 'zh-CN' };

export function formatLegalDate(day: string, language: AppLanguage): string {
  return new Intl.DateTimeFormat(LOCALE[language], { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(day));
}
