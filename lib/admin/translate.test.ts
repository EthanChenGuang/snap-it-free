import { describe, expect, it, vi } from 'vitest';
import { translateListing, translateListingWithProviders, translateWithProvider } from './translate';

const SAMPLE_OUTPUT = {
  title_en: 'Free sofa',
  title_zh: '免费沙发',
  description_en: 'Good condition',
  description_zh: '状况良好',
  category_en: 'Furniture',
  category_zh: '家具',
};

function mockFetchResponse(body: unknown, ok = true) {
  const text = JSON.stringify(body);
  return {
    ok,
    status: ok ? 200 : 500,
    text: async () => text,
    json: async () => body,
  };
}

describe('translateListing', () => {
  const input = {
    title: 'Divano gratis',
    description: 'Buone condizioni',
    category: 'Arredamento',
  };

  it('returns OpenRouter result on success', async () => {
    const result = await translateListing(input, {
      openRouterGenerate: vi.fn().mockResolvedValue(JSON.stringify(SAMPLE_OUTPUT)),
      geminiGenerate: vi.fn(),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.translations.title_en).toBe('Free sofa');
    }
  });

  it('falls back to Gemini when OpenRouter fails', async () => {
    const result = await translateListing(input, {
      openRouterGenerate: vi.fn().mockRejectedValue(new Error('OpenRouter down')),
      geminiGenerate: vi.fn().mockResolvedValue(JSON.stringify(SAMPLE_OUTPUT)),
    });
    expect(result.ok).toBe(true);
  });

  it('returns queue signal when both providers fail (D-27)', async () => {
    const result = await translateListing(input, {
      geminiGenerate: vi.fn().mockResolvedValue(null),
      openRouterGenerate: vi.fn().mockResolvedValue(null),
    });
    expect(result).toEqual({
      ok: false,
      queue: true,
      error: 'All translation providers failed',
    });
  });
});

describe('translateListingWithProviders timeout wiring', () => {
  const input = {
    title: 'Divano gratis',
    description: 'Buone condizioni',
    category: 'Arredamento',
  };

  it('passes an AbortSignal to every OpenRouter fetch call', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      mockFetchResponse({
        choices: [{ message: { content: JSON.stringify(SAMPLE_OUTPUT) } }],
        usage: { prompt_tokens: 320, completion_tokens: 130 },
      }),
    );

    const result = await translateListingWithProviders(input, {
      openRouterApiKey: 'key',
      openRouterModel: 'test/model',
      fetchFn,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.usage.inputTokens).toBe(320);
      expect(result.usage.outputTokens).toBe(130);
      expect(result.usage.costUsd).toBeGreaterThan(0);
    }
    expect(fetchFn.mock.calls[0][1].signal instanceof AbortSignal).toBe(true);
  });

  it('returns as soon as the first provider succeeds (parallel race)', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('generativelanguage.googleapis.com')) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return mockFetchResponse({
          candidates: [{ content: { parts: [{ text: JSON.stringify(SAMPLE_OUTPUT) }] } }],
          usageMetadata: { promptTokenCount: 320, candidatesTokenCount: 130 },
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 500));
      return mockFetchResponse({
        choices: [{ message: { content: JSON.stringify(SAMPLE_OUTPUT) } }],
      });
    });

    const start = Date.now();
    const result = await translateListingWithProviders(input, {
      geminiApiKey: 'gemini-key',
      openRouterApiKey: 'or-key',
      openRouterModel: 'test/model',
      geminiModel: 'gemini-flash-latest',
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    expect(result.ok).toBe(true);
    expect(Date.now() - start).toBeLessThan(400);
  });

  it('treats an aborted OpenRouter call as a failure and still reports the queue signal', async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));

    const result = await translateListingWithProviders(input, {
      openRouterApiKey: 'key',
      openRouterModel: 'test/model',
      fetchFn,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('OpenRouter (test/model)');
    }
  });
});

describe('translateWithProvider', () => {
  const answer = (over: object) =>
    vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...SAMPLE_OUTPUT, ...over }) } }] })));
  const ask = async (input: { title: string; description?: string }, fetchFn: ReturnType<typeof answer>) =>
    translateWithProvider('openrouter', input, { openRouterApiKey: 'key', fetchFn: fetchFn as unknown as typeof fetch });

  it('removes characters the database refuses and keeps whole emoji', async () => {
    const { result } = await ask({ title: 'Divano' }, answer({ title_zh: '沙\u0000发\ud83d 😀', description_en: '\ude00ok' }));
    expect(result?.translations).toMatchObject({ title_zh: '沙发 😀', description_en: 'ok' });
  });

  it('does not cut the text inside an emoji', async () => {
    const fetchFn = answer({});
    await ask({ title: 'Divano', description: `${'a'.repeat(1999)}😀 fine` }, fetchFn);
    const body = String((fetchFn.mock.calls[0][1] as RequestInit).body);
    expect(body).toContain('aaa…');
    expect(body).not.toMatch(/\\ud83d/i);
  });

  it.each([
    ['a very long title', { title: 'Divano' }, { title_zh: '沙'.repeat(200) }],
    ['a very long description', { title: 'Divano', description: 'Bello' }, { description_en: 'a'.repeat(200) }],
    ['the Italian title as Chinese', { title: 'Divano Letto', description: 'Bello' }, { title_zh: 'Divano Letto' }],
    ['the Italian title in both languages, description too', { title: 'Divano Letto', description: 'Bello' }, { title_en: 'Divano Letto', title_zh: 'Divano Letto', description_zh: 'Bello' }],
    ['the Italian title in both languages, no description', { title: 'Divano Letto' }, { title_en: 'Divano Letto', title_zh: 'Divano Letto' }],
    ['an Italian title with a number', { title: 'Divano 3 posti' }, { title_en: 'Divano 3 posti', title_zh: 'Divano 3 posti' }],
    ['an advert', { title: 'Divano' }, { title_zh: 'Buy at evil.example' }],
  ])('refuses %s', async (_name, input, over) => {
    expect(await ask(input, answer(over))).toMatchObject({ result: null, failure: 'unusable_answer' });
  });

  it.each([
    [{ title: 'iPhone 8' }],
    [{ title: 'Samsung S8 - 64GB' }],
    [{ title: 'nintendo switch', description: 'Funziona' }],
    [{ title: '1984' }],
  ])('accepts a name left as it is: %o', async (input) => {
    expect((await ask(input, answer({ title_en: input.title, title_zh: input.title }))).result).not.toBeNull();
  });

  it.each([
    ['Retry-After', new Response('{}', { status: 429, headers: { 'retry-after': '7' } }), 7000],
    ['the delay of Gemini', new Response('{"error":{"message":"quota","details":[{"retryDelay":"34.5s"}]}}', { status: 429 }), 34_500],
    ['neither', new Response('{}', { status: 429 }), undefined],
  ])('reads how long to wait from %s', async (_name, response, ms) => {
    expect(await ask({ title: 'x' }, vi.fn(async () => response))).toMatchObject({ failure: 'rate_limited', retryAfterMs: ms });
  });
});
