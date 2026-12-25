import { describe, expect, it } from 'vitest';
import { funnelHref, parseFunnelQuery, type FunnelQuery } from './onboarding-funnel-query';

const standard: FunnelQuery = { days: 28, mode: 'free', includeDays: [] };

describe('the address of the onboarding report', () => {
  it('is the plain page for the default view', () => {
    expect(parseFunnelQuery({})).toEqual(standard);
    expect(funnelHref(standard)).toBe('/admin/onboarding');
  });

  it('survives a round trip', () => {
    const query: FunnelQuery = { days: 7, mode: 'paid', version: 2, includeDays: ['2026-12-09', '2026-12-16'] };
    const href = funnelHref(query);
    expect(href).toBe('/admin/onboarding?days=7&mode=paid&version=2&include=2026-12-09,2026-12-16');
    expect(parseFunnelQuery(Object.fromEntries(new URL(href, 'http://local.test').searchParams))).toEqual(query);
  });

  it.each([
    [{ days: '9999', mode: 'x', version: '-1', include: 'today' }],
    [{ version: '0' }],
    [{ version: '1e3', include: '2026-12-09T00:00' }],
  ])('falls back to the default for %j', (params) => {
    expect(parseFunnelQuery(params)).toEqual(standard);
  });

  it('takes the first of repeated values, and each day once', () => {
    expect(parseFunnelQuery({ days: ['7', '28'], include: '2026-12-16,2026-12-09,2026-12-16' })).toEqual({
      ...standard, days: 7, includeDays: ['2026-12-09', '2026-12-16'],
    });
  });

  it('caps the number of days', () => {
    const include = Array.from({ length: 90 }, (_, i) => `20${10 + i}-01-01`).join(',');
    expect(parseFunnelQuery({ include }).includeDays).toHaveLength(56);
  });
});
