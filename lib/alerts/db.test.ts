import { describe, expect, it, vi } from 'vitest';
import { insertAlert, isMissingAlertsCityColumn, normalizeAlertRow, selectAlertById, updateAlertRow } from './db';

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

/** One stored alert; every request that names the city column fails, as without migration 040. */
function storedAlert(row: Record<string, unknown>) {
  const answer = (named: boolean) =>
    named ? { data: null, error: { message: 'column alerts.city does not exist' } } : { data: { ...row }, error: null };
  const chain = (named: boolean, patch?: Record<string, unknown>) => {
    const builder = {
      eq: () => builder,
      select: (columns: string) => chain(named || columns.includes('city'), patch),
      single: async () => (named || Object.assign(row, patch), answer(named)),
      maybeSingle: async () => answer(named),
    };
    return builder;
  };
  return { from: () => ({ select: (columns: string) => chain(columns.includes('city')), update: (patch: Record<string, unknown>) => chain('city' in patch, patch) }) } as never;
}

describe('editing a city alert without the city column', () => {
  const base = { id: 'abc', zone: null, enabled: true, created_at: '2026-01-01T00:00:00Z' };

  it('reads the city from the keyword', async () => {
    const { data } = await selectAlertById(storedAlert({ ...base, keyword: '@city:padova@letto' }), 'abc', 'user-1');
    expect(data).toMatchObject({ keyword: 'letto', city: 'padova', enabled: true });
  });

  it.each([
    ['a new keyword', { keyword: 'letto matrimoniale', city: 'padova' }, '@city:padova@letto matrimoniale'],
    ['no keyword', { keyword: null, city: 'padova' }, '@city:padova@'],
    ['another city', { keyword: 'letto', city: 'milano' }, '@city:milano@letto'],
    ['no city', { keyword: 'letto', city: null }, 'letto'],
  ])('stores %s', async (_name, patch, stored) => {
    const row = { ...base, keyword: '@city:padova@letto' };
    const { data, error } = await updateAlertRow(storedAlert(row), 'abc', 'user-1', { enabled: true, zone: null, ...patch });
    expect(error).toBeNull();
    expect(data).toMatchObject(patch);
    expect(row.keyword).toBe(stored);
  });
});
