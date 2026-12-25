import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeTranslationDb, openRouterAnswer } from '../../../test/fake-translation-db.js';
import { DEFAULT_TRANSLATE_CONCURRENCY, translateBatch, type TranslationWorkItem } from './ingest.js';
import { openTranslationProviders } from '../../../lib/admin/translation-batch.js';

const fetchMock = vi.fn();

const buildItems = (count: number): TranslationWorkItem[] =>
  Array.from({ length: count }, (_, i) => ({
    listingId: `listing-${i}`,
    source: 'subito',
    title: `Title ${i}`,
    description: `Description ${i}`,
    category: 'informatica',
  }));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock.mockReset().mockImplementation(async () => openRouterAnswer()));
  vi.stubEnv('OPENROUTER_API_KEY', 'key');
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const translate = (db: ReturnType<typeof fakeTranslationDb>, count: number, concurrency?: number) =>
  translateBatch(db.client, buildItems(count), concurrency, openTranslationProviders());

describe('translateBatch', () => {
  it('without a key reads and writes nothing, so neither the queue nor the daily counter grows', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');
    const db = fakeTranslationDb();
    await translateBatch(db.client, buildItems(5));
    await translateBatch(db.client, buildItems(5));
    expect(db.calls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.log).toHaveBeenCalledTimes(1);
  });

  it('translates every item with the Italian category label', async () => {
    const db = fakeTranslationDb({ listings: buildItems(5).map((item) => ({ id: item.listingId, title_zh: null })) });
    await translate(db, 5);
    expect(db.tables.listings.every((row) => row.title_zh)).toBe(true);
    expect(db.counter()).toBe(5);
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('Informatica');
  });

  it('makes zero LLM calls and zero writes when auto_translate is false', async () => {
    const db = fakeTranslationDb({ scraper_global_config: [{ auto_translate: false }] });
    await translate(db, 3);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.calls.map((call) => call.op)).toEqual(['select']);
  });

  it('does nothing when the config cannot be read', async () => {
    const db = fakeTranslationDb({}, () => 'connection lost');
    await translate(db, 3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns immediately for an empty work list without any Supabase calls', async () => {
    const db = fakeTranslationDb();
    await translateBatch(db.client, []);
    expect(db.calls).toEqual([]);
  });

  it('stops at the daily cap without over-counting from concurrent dispatch', async () => {
    const db = fakeTranslationDb({ scraper_global_config: [{ daily_translation_cap: 2 }] });
    await translate(db, 5);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(db.counter()).toBe(2);
  });

  it('notes a listing whose translation is unusable, with incrementing attempts', async () => {
    fetchMock.mockImplementation(async () => openRouterAnswer('no JSON'));
    const db = fakeTranslationDb();
    for (const attempts of [1, 2, 3]) {
      await translate(db, 1);
      expect(db.tables.translation_queue).toMatchObject([{ listing_id: 'listing-0', attempts }]);
    }
  });

  it('caps concurrent requests at the configured limit', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    fetchMock.mockImplementation(async () => {
      maxInFlight = Math.max(maxInFlight, (inFlight += 1));
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return openRouterAnswer();
    });
    await translate(fakeTranslationDb(), 8, 3);
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('respects the default concurrency constant when no override is passed', () => {
    expect(DEFAULT_TRANSLATE_CONCURRENCY).toBe(4);
  });
});
