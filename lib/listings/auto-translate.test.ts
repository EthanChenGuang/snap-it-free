import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TRANSLATION, fakeTranslationDb, openRouterAnswer } from '../../test/fake-translation-db';
import { openAutoTranslation } from './auto-translate';

const HOUR = 3_600_000;
const NOW = new Date('2026-12-25T07:20:00Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString();
const fetchMock = vi.fn();

const listing = (id: string, over: Record<string, unknown> = {}) => ({
  id, source: 'subito', title: `Titolo ${id}`, description: 'Testo', category: 'informatica', title_en: null, title_zh: null,
  status: 'active', posted_at: ago(5), expires_at: ago(-100), ...over,
});
const event = (id: string, over: Record<string, unknown> = {}) => ({ id: `e-${id}`, listing_id: id, status: 'pending', created_at: ago(2), ...over });
const translatedTitles = () => fetchMock.mock.calls.map(([, init]) => String(init.body).match(/Titolo ([\w-]+)/)![1]);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubEnv('OPENROUTER_API_KEY', 'or-key');
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.stubGlobal('fetch', fetchMock.mockReset().mockImplementation(async () => openRouterAnswer()));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('openAutoTranslation', () => {
  it('translates the listings of pending events, but no post, no gone and no translated listing', async () => {
    const done = { title_en: 'x', title_zh: 'x' };
    const db = fakeTranslationDb({
      listings: [
        listing('new'), listing('own', { source: 'ugc' }), listing('gone', { status: 'claimed' }),
        listing('expired', { expires_at: ago(1) }), listing('done', done), listing('handled'),
      ],
      listing_events: [event('new'), event('own'), event('gone'), event('expired'), event('done'), event('handled', { status: 'processed' })],
    });
    const run = await openAutoTranslation(db.client, Date.now());
    await run.beforeMatching();
    expect(translatedTitles()).toEqual(['new']);
    expect(db.tables.listings[0].title_zh).toBe(FAKE_TRANSLATION.title_zh);
    expect(run.report).toMatchObject({ enabled: true, keys: ['openrouter'], events: { wanted: 1, translated: 1 }, catchUp: null });
    expect(db.tables.translation_usage_log[0].source).toBe('ingest');
  });

  it('catches up on the last 14 days, newest first, without posts and given up listings', async () => {
    const failed = { last_error: 'Not translated: openrouter unusable_answer', updated_at: ago(12) };
    const db = fakeTranslationDb({
      listings: [
        listing('older', { posted_at: ago(200) }), listing('newer', { posted_at: ago(3) }), listing('too-old', { posted_at: ago(15 * 24) }),
        listing('own', { source: 'ugc' }), listing('given-up'), listing('tried-twice', { posted_at: ago(4) }), listing('legacy', { posted_at: ago(100) }),
      ],
      translation_queue: [
        { listing_id: 'given-up', attempts: 3, ...failed },
        { listing_id: 'tried-twice', attempts: 2, ...failed },
        { listing_id: 'legacy', attempts: 90, last_error: 'All translation providers failed', updated_at: ago(1) },
      ],
    });
    const run = await openAutoTranslation(db.client, Date.now());
    await run.catchUp();
    expect(translatedTitles()).toEqual(['newer', 'legacy', 'older', 'tried-twice']);
    expect(db.tables.translation_usage_log[0].source).toBe('backfill');
  });

  it('takes listings that failed before last, and those of this run not again', async () => {
    fetchMock.mockImplementation(async (_url, init) => openRouterAnswer(/Titolo bad/.test(String(init.body)) ? 'no JSON' : undefined));
    const db = fakeTranslationDb({
      listings: [listing('bad-1'), listing('bad-2'), listing('good')],
      listing_events: [event('bad-1', { created_at: ago(3) }), event('bad-2', { created_at: ago(3) }), event('good')],
    });
    for (const expected of [['bad-1', 'bad-2', 'good'], ['new', 'bad-1', 'bad-2']]) {
      fetchMock.mockClear();
      const run = await openAutoTranslation(db.client, Date.now());
      await run.beforeMatching();
      await run.catchUp();
      expect(translatedTitles()).toEqual(expected);
      vi.setSystemTime(Date.now() + 12 * HOUR);
      db.tables.listings.push(listing('new'));
      db.tables.listing_events.push(event('new'));
    }
  });

  it("does not even read people's own posts, in both steps", async () => {
    const db = fakeTranslationDb({ listings: [listing('own', { source: 'ugc' }), listing('new')], listing_events: [event('own')] });
    const run = await openAutoTranslation(db.client, Date.now());
    await run.beforeMatching();
    await run.catchUp();
    const read = (table: string) => db.calls.filter((call) => call.table === table && call.op === 'select').map((call) => call.result!.map((row) => row.id));
    expect(read('listing_events')).toEqual([[]]);
    expect(read('listings')).toEqual([['new']]);
  });

  it.each([
    ['the morning run leaves slots for the evening', '2026-12-25T07:20:00Z', 10],
    ['the evening run may use the rest', '2026-12-25T19:20:00Z', 30],
  ])('%s', async (_name, now, translated) => {
    vi.setSystemTime(new Date(now));
    const db = fakeTranslationDb({
      listings: Array.from({ length: 30 }, (_, index) => listing(`l${index}`)),
      scraper_global_config: [{ translations_today: 340 }],
    });
    const run = await openAutoTranslation(db.client, Date.now());
    await run.catchUp();
    expect(run.report.catchUp).toMatchObject({ translated });
  });

  it('does nothing and lets no alert wait when translation is switched off', async () => {
    const db = fakeTranslationDb({ listings: [listing('new')], listing_events: [event('new')], scraper_global_config: [{ auto_translate: false }] });
    const run = await openAutoTranslation(db.client, Date.now());
    await run.beforeMatching();
    await run.catchUp();
    expect(run.waitForTranslation).toBe(false);
    expect(run.report).toEqual({ enabled: false, keys: ['openrouter'], events: null, catchUp: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks a provider without credit no second time in the catch-up', async () => {
    fetchMock.mockImplementation(async () => openRouterAnswer('Insufficient credits', 402));
    const db = fakeTranslationDb({ listings: [listing('new'), listing('other')], listing_events: [event('new')] });
    const run = await openAutoTranslation(db.client, Date.now());
    await run.beforeMatching();
    await run.catchUp();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(run.report.events).toMatchObject({ failed: 1, reasons: { 'openrouter no_credit': 1 } });
    expect(run.report.catchUp).toMatchObject({ wanted: 2, failed: 0, stopped: 'no_provider' });
    expect(run.waitForTranslation).toBe(true);
  });

  it('reports a failed read instead of stopping the alerts', async () => {
    const db = fakeTranslationDb({}, (call) => (call.table === 'listing_events' ? 'connection lost' : undefined));
    const run = await openAutoTranslation(db.client, Date.now());
    await run.beforeMatching();
    expect(run.report.events).toEqual({ error: 'connection lost' });
  });
});
