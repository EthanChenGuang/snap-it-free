import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TRANSLATION, fakeTranslationDb, geminiAnswer, openRouterAnswer } from '../../test/fake-translation-db';
import { openTranslationProviders, translateListings, type TranslationItem } from './translation-batch';

const items = (count: number, over: Partial<TranslationItem> = {}): TranslationItem[] =>
  Array.from({ length: count }, (_, index) => ({ listingId: `l${index}`, source: 'subito', title: `Computer ${index}`, ...over }));
const rows = (count: number) => items(count).map((item) => ({ id: item.listingId, title: item.title, title_zh: null }));

type Db = ReturnType<typeof fakeTranslationDb>;
function run(db: Db, list: TranslationItem[], fetchFn: unknown, over: Partial<Parameters<typeof translateListings>[2]> = {}) {
  return translateListings(db.client, list, {
    preferred: 'openrouter',
    providers: openTranslationProviders(),
    logSource: 'ingest',
    fetchFn: fetchFn as typeof fetch,
    ...over,
  });
}
const host = (call: unknown[]) => new URL(String(call[0])).host;

beforeEach(() => {
  vi.stubEnv('OPENROUTER_API_KEY', 'or-key');
  vi.stubEnv('GEMINI_API_KEY', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('translateListings', () => {
  it('stores the translation, removes the queue row, logs the usage and counts it', async () => {
    const db = fakeTranslationDb({ listings: rows(3), translation_queue: [{ listing_id: 'l1', attempts: 4, last_error: 'All translation providers failed' }] });
    const summary = await run(db, items(3), vi.fn(async () => openRouterAnswer()));

    expect(summary).toMatchObject({ wanted: 3, translated: 3, failed: 0, reasons: {}, stopped: null });
    expect(summary.costUsd).toBeGreaterThan(0);
    expect(db.tables.listings.map((row) => row.title_zh)).toEqual(Array(3).fill(FAKE_TRANSLATION.title_zh));
    expect(db.tables.translation_queue).toEqual([]);
    expect(db.tables.translation_usage_log).toHaveLength(3);
    expect(db.tables.translation_usage_log[0]).toMatchObject({ provider: 'openrouter', source: 'ingest' });
    expect(db.counter()).toBe(3);
  });

  const logged = async (body: object, env: Record<string, string> = {}) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const db = fakeTranslationDb({ listings: rows(1) });
    const summary = await run(db, items(1), vi.fn(async () => new Response(JSON.stringify(body))));
    return { summary, row: db.tables.translation_usage_log[0] };
  };
  const openRouterBody = (usage: object) => ({ choices: [{ message: { content: JSON.stringify(FAKE_TRANSLATION) } }], usage });
  const geminiBody = (modelVersion: string) => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(FAKE_TRANSLATION) }] } }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 800 },
    modelVersion,
  });
  const geminiOnly = { OPENROUTER_API_KEY: '', GEMINI_API_KEY: 'g-key', GEMINI_MODEL: 'gemini-flash-latest' };

  it('logs what OpenRouter charged', async () => {
    const body = openRouterBody({ prompt_tokens: 300, completion_tokens: 200, cost: 0.0123 });
    const { summary, row } = await logged(body, { OPENROUTER_FALLBACK_MODEL: 'other/model' });
    expect(row).toMatchObject({ model: 'other/model', cost_usd: 0.0123 });
    expect(summary).toMatchObject({ costUsd: 0.0123, unpriced: 0 });
  });

  it('logs the Gemini model behind the alias, with thinking as output', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T07:00:00Z'), toFake: ['Date'] });
    const { row } = await logged(geminiBody('gemini-3.8-flash'), geminiOnly);
    expect(row).toMatchObject({ model: 'gemini-3.8-flash', output_tokens: 1000 });
    expect(row.cost_usd).toBeCloseTo(0.0045, 8);
  });

  it('marks a cost without a known price in the log and the summary, and estimates it high', async () => {
    const { summary, row } = await logged(geminiBody('gemini-9-flash'), geminiOnly);
    expect(row.model).toBe('gemini-9-flash (price unknown)');
    expect(row.cost_usd).toBeCloseTo(0.014, 8);
    expect(summary.unpriced).toBe(1);
  });

  it("never sends a person's own post", async () => {
    const db = fakeTranslationDb({ listings: rows(1) });
    const fetchFn = vi.fn();
    expect(await run(db, items(1, { source: 'ugc' }), fetchFn)).toMatchObject({ wanted: 0, translated: 0 });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(db.calls).toEqual([]);
  });

  it('asks the chosen provider only, and the other one when it fails', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'g-key');
    const working = vi.fn(async () => openRouterAnswer());
    await run(fakeTranslationDb({ listings: rows(4) }), items(4), working);
    expect(working).toHaveBeenCalledTimes(4);

    const db = fakeTranslationDb({ listings: rows(1) });
    const broken = vi.fn(async (url: string) => (url.includes('openrouter') ? openRouterAnswer('down', 503) : geminiAnswer()));
    const summary = await run(db, items(1), broken);
    expect(broken.mock.calls.map(host)).toEqual(['openrouter.ai', 'generativelanguage.googleapis.com']);
    expect(summary).toMatchObject({ translated: 1, failed: 0, reasons: { 'openrouter provider_error': 1 } });
  });

  it.each([
    [401, 'User not found: or-key', 'key_rejected'],
    [402, 'Insufficient credits', 'no_credit'],
    [404, 'No endpoints found', 'model_unavailable'],
  ])('stops at once on %i, uses nothing of the cap and writes no failure rows', async (status, message, reason) => {
    const db = fakeTranslationDb({ listings: rows(300) });
    const fetchFn = vi.fn(async () => openRouterAnswer(message, status));
    const summary = await run(db, items(300), fetchFn);

    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(8);
    expect(summary).toMatchObject({ translated: 0, stopped: 'no_provider' });
    expect(Object.keys(summary.reasons)).toEqual([`openrouter ${reason}`]);
    expect(JSON.stringify(summary)).not.toContain('or-key');
    expect(db.tables.translation_queue).toEqual([]);
    expect(db.counter()).toBe(0);
  });

  it('recognises the answer of Gemini to a wrong key', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'g-key');
    const fetchFn = vi.fn(async () => geminiAnswer('API key not valid. Please pass a valid API key.', 400));
    const summary = await run(fakeTranslationDb(), items(50), fetchFn);
    expect(Object.keys(summary.reasons)).toEqual(['gemini key_rejected']);
    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it('gives up on a provider that is down, also when the failure comes with status 200', async () => {
    for (const answer of [
      () => openRouterAnswer('bad gateway', 502),
      () => new Response(JSON.stringify({ error: { code: 502, message: 'upstream' } })),
    ]) {
      const db = fakeTranslationDb({ listings: rows(300) });
      const fetchFn = vi.fn(async () => answer());
      const summary = await run(db, items(300), fetchFn);
      expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(16);
      expect(summary).toMatchObject({ stopped: 'no_provider', translated: 0 });
      expect(Object.keys(summary.reasons)).toEqual(['openrouter provider_error']);
      // The few that were tried go last next time, but an outage does not count against them.
      expect(db.tables.translation_queue).toHaveLength(summary.failed);
      expect(new Set(db.tables.translation_queue.map((row) => row.attempts))).toEqual(new Set([0]));
    }
  });

  it('does nothing without a key', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');
    const db = fakeTranslationDb({ listings: rows(5) });
    const fetchFn = vi.fn();
    expect(await run(db, items(5), fetchFn)).toMatchObject({ failed: 0, stopped: 'no_provider' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(db.calls).toEqual([]);
  });

  it('notes an unusable answer for the listing, starting a new count after old rows, and goes on', async () => {
    const db = fakeTranslationDb({
      listings: rows(20),
      translation_queue: [{ listing_id: 'l0', attempts: 40, last_error: 'All translation providers failed' }],
    });
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) =>
      String(init.body).includes('Computer 0') ? openRouterAnswer({ ...FAKE_TRANSLATION, title_zh: ' ' }) : openRouterAnswer(),
    );
    for (const attempts of [1, 2]) {
      expect(await run(db, items(20), fetchFn)).toMatchObject({ translated: 19, failed: 1, stopped: null });
      expect(db.tables.translation_queue).toMatchObject([
        { listing_id: 'l0', attempts, status: 'failed', last_error: 'Not translated: openrouter unusable_answer' },
      ]);
    }
    expect(db.counter()).toBe(40);
  });

  it.each([
    ['text the database refuses', '22P05'],
    ['a constraint', '23514'],
    ['a body PostgREST cannot read', 'PGRST102'],
  ])('blames the listing, not the database, for %s', async (_name, code) => {
    let updates = 0;
    const db = fakeTranslationDb({ listings: rows(40) }, (call) =>
      call.table === 'listings' && call.op === 'update' && (updates += 1) === 1 ? { code, message: 'refused' } : undefined,
    );
    const summary = await run(db, items(40), vi.fn(async () => openRouterAnswer()));
    expect(summary).toMatchObject({ translated: 39, failed: 1, reasons: { 'openrouter unusable_answer': 1 }, stopped: null });
    expect(db.tables.translation_queue).toMatchObject([{ attempts: 1 }]);
    expect(db.counter()).toBe(40);
  });

  describe('when the provider answers "too many requests"', () => {
    const limited = (retryAfter?: string) =>
      new Response('{"error":{"code":429,"message":"slow down"}}', { status: 429, headers: retryAfter ? { 'retry-after': retryAfter } : {} });
    const settle = async <T,>(promise: Promise<T>): Promise<T> => {
      await vi.runAllTimersAsync();
      return promise;
    };
    beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-26T07:00:00Z') }));

    it('waits as long as asked, goes on with fewer requests and translates everything', async () => {
      let calls = 0;
      let open = 0;
      let mostAfter = 0;
      const times: number[] = [];
      const fetchFn = vi.fn(async () => {
        const call = (calls += 1);
        times.push(Date.now());
        open += 1;
        if (call > 17) mostAfter = Math.max(mostAfter, open);
        await new Promise((resolve) => setTimeout(resolve, 10));
        open -= 1;
        return call === 10 ? limited('7') : openRouterAnswer();
      });
      const db = fakeTranslationDb({ listings: rows(60) });
      expect(await settle(run(db, items(60), fetchFn))).toMatchObject({
        translated: 60, failed: 0, reasons: { 'openrouter rate_limited': 1 }, stopped: null,
      });
      expect(Math.max(...times.slice(1).map((time, index) => time - times[index]))).toBeGreaterThanOrEqual(6_900);
      expect(mostAfter).toBeLessThanOrEqual(4);
      expect(db.counter()).toBe(60);
    });

    it('takes requests refused together as one limit', async () => {
      let calls = 0;
      const fetchFn = vi.fn(async () => {
        const call = (calls += 1);
        await new Promise((resolve) => setTimeout(resolve, 10));
        return call <= 8 ? limited() : openRouterAnswer();
      });
      expect(await settle(run(fakeTranslationDb({ listings: rows(30) }), items(30), fetchFn))).toMatchObject({ translated: 30, stopped: null });
    });

    it('gives up after three limits in a row, uses nothing of the cap and blames no listing', async () => {
      const db = fakeTranslationDb({ listings: rows(300) });
      const fetchFn = vi.fn(async () => limited());
      const startedAt = Date.now();
      expect(await settle(run(db, items(300), fetchFn))).toMatchObject({ translated: 0, stopped: 'no_provider' });
      expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(8 + 4 + 2);
      expect(Date.now() - startedAt).toBeLessThan(20_000);
      expect(db.counter()).toBe(0);
      expect(db.tables.translation_queue).toEqual([]);
    });

    it('does not wait for a long limit', async () => {
      const fetchFn = vi.fn(async () => limited('3600'));
      expect(await settle(run(fakeTranslationDb(), items(50), fetchFn))).toMatchObject({ stopped: 'no_provider' });
      expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(8);
    });

    it('does not wait past the deadline', async () => {
      const deadline = Date.now() + 15_000;
      const fetchFn = vi.fn(async () => limited('12'));
      expect(await settle(run(fakeTranslationDb(), items(50), fetchFn, { deadline }))).toMatchObject({ translated: 0, stopped: 'time' });
      expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(8);
      expect(Date.now()).toBeLessThan(deadline);
    });
  });

  it('counts a listing that fails while others work, so that it is given up', async () => {
    const db = fakeTranslationDb({ listings: rows(10) });
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      if (String(init.body).includes('Computer 0')) throw new DOMException('timed out', 'TimeoutError');
      return openRouterAnswer();
    });
    await run(db, items(10), fetchFn);
    expect(db.tables.translation_queue).toMatchObject([
      { listing_id: 'l0', attempts: 1, last_error: 'Not translated: openrouter timeout' },
    ]);
  });

  it('goes on after ten bad listings in a row', async () => {
    const db = fakeTranslationDb({ listings: rows(30) });
    let calls = 0;
    const fetchFn = vi.fn(async () => openRouterAnswer((calls += 1) <= 10 ? 'no JSON' : undefined));
    expect(await run(db, items(30), fetchFn)).toMatchObject({ translated: 20, failed: 10, stopped: null });
  });

  it('stops when translations cannot be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = fakeTranslationDb({ listings: rows(100) }, (call) =>
      call.table === 'listings' && call.op === 'update' ? 'connection lost' : undefined,
    );
    const fetchFn = vi.fn(async () => openRouterAnswer());
    expect(await run(db, items(100), fetchFn)).toMatchObject({ translated: 0, stopped: 'database' });
    expect(fetchFn.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it('keeps to the cap and to the slots it must leave free', async () => {
    const config = [{ translations_today: 470, daily_translation_cap: 500 }];
    const capped = fakeTranslationDb({ listings: rows(60), scraper_global_config: config });
    expect(await run(capped, items(60), vi.fn(async () => openRouterAnswer()))).toMatchObject({ translated: 30, stopped: 'cap' });
    expect(capped.counter()).toBe(500);

    const reserved = fakeTranslationDb({ listings: rows(60), scraper_global_config: config });
    expect(await run(reserved, items(60), vi.fn(async () => openRouterAnswer()), { keepFree: 20 })).toMatchObject({ translated: 10 });
    expect(reserved.counter()).toBe(480);
  });

  it('counts right when the scraper and the site translate at the same time', async () => {
    const db = fakeTranslationDb({
      listings: rows(90),
      scraper_global_config: [{ translations_today: 7, daily_translation_cap: 80 }],
    });
    const fetchFn = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return openRouterAnswer();
    });
    const both = await Promise.all([
      run(db, items(90).slice(0, 45), fetchFn),
      run(db, items(90).slice(45), fetchFn, { concurrency: 4 }),
    ]);
    const translated = both[0].translated + both[1].translated;
    expect(translated).toBeGreaterThan(50);
    expect(fetchFn).toHaveBeenCalledTimes(translated);
    expect(db.counter()).toBe(7 + translated);
    expect(db.counter()).toBeLessThanOrEqual(80);
  });

  it('limits parallel requests', async () => {
    let open = 0;
    let most = 0;
    const fetchFn = vi.fn(async () => {
      most = Math.max(most, (open += 1));
      await new Promise((resolve) => setTimeout(resolve, 2));
      open -= 1;
      return openRouterAnswer();
    });
    await run(fakeTranslationDb({ listings: rows(30) }), items(30), fetchFn, { concurrency: 3 });
    expect(most).toBe(3);
  });

  it('ends at the deadline, also with requests that hang, and does not blame the provider for it', async () => {
    const hanging = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    // Shorten the 5.05 s that are left, so that the test does not take them.
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), 100);
      return controller.signal;
    });
    const db = fakeTranslationDb({ listings: rows(50) });
    const providers = openTranslationProviders();
    const summary = await run(db, items(50), hanging, { providers, deadline: Date.now() + 5_050 });
    expect(Math.max(...timeout.mock.calls.map(([ms]) => ms))).toBeLessThanOrEqual(5_050);
    expect(summary).toMatchObject({ translated: 0, failed: 8, reasons: { 'openrouter timeout': 8 }, stopped: 'time' });
    expect(hanging).toHaveBeenCalledTimes(8);
    expect(providers.usable('openrouter')).toEqual(['openrouter']);
    expect(db.tables.translation_queue).toEqual([]);
  });

  it('starts nothing without enough time', async () => {
    const fetchFn = vi.fn();
    expect(await run(fakeTranslationDb(), items(5), fetchFn, { deadline: Date.now() + 1_000 })).toMatchObject({ stopped: 'time' });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
