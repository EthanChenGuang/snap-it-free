import { expect, it } from 'vitest';
import { formatLegalDate } from './last-updated';

it('writes the date in each language, whatever the time zone', () => {
  expect(formatLegalDate('2026-12-25', 'en')).toBe('December 25, 2026');
  expect(formatLegalDate('2026-12-25', 'it')).toBe('25 dicembre 2026');
  expect(formatLegalDate('2027-01-01', 'zh')).toBe('2027年1月1日');
});
