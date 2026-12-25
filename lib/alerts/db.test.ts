import { describe, expect, it, vi } from 'vitest';
import { insertAlert, isMissingAlertsCityColumn, normalizeAlertRow } from './db';

describe('isMissingAlertsCityColumn', () => {
  it('detects missing city column errors from PostgREST', () => {
    expect(
      isMissingAlertsCityColumn({
        message: 'column alerts.city does not exist',
      }),
    ).toBe(true);
  });

  it('ignores unrelated errors', () => {
    expect(isMissingAlertsCityColumn({ message: 'permission denied' })).toBe(false);
  });
});

describe('normalizeAlertRow', () => {
  it('defaults city to null when absent', () => {
    expect(
      normalizeAlertRow({
        id: 'abc',
        keyword: 'bike',
        zone: null,
        enabled: true,
        created_at: '2026-01-01T00:00:00Z',
      }),
    ).toEqual({
      id: 'abc',
      keyword: 'bike',
      zone: null,
      city: null,
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    });
  });

  it('decodes legacy encoded keyword payloads', () => {
    expect(
      normalizeAlertRow({
        id: 'abc',
        keyword: '@city:venice@apple',
        zone: null,
        enabled: true,
        created_at: '2026-01-01T00:00:00Z',
      }),
    ).toEqual({
      id: 'abc',
      keyword: 'apple',
      zone: null,
      city: 'venice',
      enabled: true,
      created_at: '2026-01-01T00:00:00Z',
    });
  });
});

describe('insertAlert without the city column', () => {
  const missing = { message: "Could not find the 'city' column of 'alerts' in the schema cache" };

  it.each([
    [null, 'divano'],
    ['venice' as const, '@city:venice@divano'],
  ])('saves an alert with city %s', async (city, stored) => {
    const insert = vi.fn((row: Record<string, unknown>) => ({
      select: () => ({
        single: async () =>
          'city' in row
            ? { data: null, error: missing }
            : { data: { id: 'abc', created_at: '2026-01-01T00:00:00Z', ...row }, error: null },
      }),
    }));
    const result = await insertAlert({ from: () => ({ insert }) } as never, {
      user_id: 'user-1', keyword: 'divano', zone: null, city, enabled: true,
    });
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ keyword: 'divano', city });
    expect(insert.mock.lastCall?.[0]).toMatchObject({ keyword: stored });
  });
});
