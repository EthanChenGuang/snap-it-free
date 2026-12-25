import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeTranslationDb } from '../../test/fake-translation-db';
import { checkAndIncrementUsage, checkTranslationCap, openTranslationSlots } from './translation-cap';

const db = (translations_today: number, over: Record<string, unknown> = {}) =>
  fakeTranslationDb({ scraper_global_config: [{ translations_today, ...over }] });

afterEach(() => vi.useRealTimers());

describe('checkTranslationCap', () => {
  it('at cap returns pauseTranslate true and scrapeAllowed true (D-43)', () => {
    const result = checkTranslationCap(500, 500);
    expect(result).toEqual({ pauseTranslate: true, scrapeAllowed: true });
  });

  it('below cap allows translation', () => {
    const result = checkTranslationCap(499, 500);
    expect(result).toEqual({ pauseTranslate: false, scrapeAllowed: true });
  });
});

describe('checkAndIncrementUsage', () => {
  it('increments usage when under cap', async () => {
    const { client, counter } = db(10);
    expect(await checkAndIncrementUsage(client)).toEqual({ allowed: true, pausedAutoTranslate: false });
    expect(counter()).toBe(11);
  });

  it('returns paused when at daily cap', async () => {
    const { client, counter } = db(500);
    expect(await checkAndIncrementUsage(client)).toEqual({ allowed: false, pausedAutoTranslate: true });
    expect(counter()).toBe(500);
  });

  it('starts at zero on a new day', async () => {
    const { client, counter } = db(500, { translations_reset_date: '2026-01-01' });
    expect(await checkAndIncrementUsage(client)).toMatchObject({ allowed: true });
    expect(counter()).toBe(1);
  });

  it('loses no count when several callers count at once', async () => {
    const { client, counter } = db(10);
    await Promise.all(Array.from({ length: 5 }, () => checkAndIncrementUsage(client)));
    expect(counter()).toBe(15);
  });
});

describe('openTranslationSlots', () => {
  it('returns what was not used', async () => {
    const { client, counter } = db(10);
    const slots = openTranslationSlots(client);
    for (let index = 0; index < 25; index += 1) expect(await slots.take()).toBe('taken');
    slots.giveBack();
    await slots.settle();
    expect(counter()).toBe(34);
    await slots.settle();
    expect(counter()).toBe(34);
  });

  it('returns nothing to the counter of the next day', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-25T23:59:00Z'), toFake: ['Date'] });
    const { client, counter, tables } = db(10, { translations_reset_date: '2026-12-25' });
    const slots = openTranslationSlots(client);
    await slots.take();
    vi.setSystemTime(new Date('2026-12-26T00:01:00Z'));
    Object.assign(tables.scraper_global_config[0], { translations_today: 3, translations_reset_date: '2026-12-26' });
    await slots.settle();
    expect(counter()).toBe(3);
  });

  it('says when the counter cannot be read', async () => {
    const { client } = fakeTranslationDb({}, () => 'connection lost');
    expect(await openTranslationSlots(client).take()).toBe('unavailable');
  });
});
