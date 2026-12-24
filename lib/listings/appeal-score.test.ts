import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseAppealScore, scoreListingAppeal, scoreUnscoredListings } from './appeal-score';

describe('parseAppealScore', () => {
  it('reads 1-5 from JSON and rejects anything else', () => {
    expect(parseAppealScore('{"score": 4}')).toBe(4);
    expect(parseAppealScore('```json\n{"score":"5"}\n```')).toBe(5);
    expect(parseAppealScore('{"score": 7}')).toBeNull();
    expect(parseAppealScore('nice sofa')).toBeNull();
  });
});

describe('scoreListingAppeal', () => {
  const image = () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });

  it('sends the watermark-free thumbnail and the key in a header, and returns score and tokens', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const href = String(url);
      if (href.startsWith('https://images.sbito.it')) return image();
      expect(href).not.toContain('key=');
      expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
      const body = JSON.parse(String(init?.body));
      expect(body.contents[0].parts[2].inline_data.mime_type).toBe('image/jpeg');
      return Response.json({
        candidates: [{ content: { parts: [{ text: '{"score": 5}' }] } }],
        usageMetadata: { promptTokenCount: 420, candidatesTokenCount: 6 },
      });
    });
    const result = await scoreListingAppeal(
      { title: 'Divano', category: 'arredamento-casalinghi', photoUrl: 'https://images.sbito.it/x?rule=gallery-mobile-1x-auto' },
      { apiKey: 'k', model: 'gemini-test', fetchFn: fetchFn as unknown as typeof fetch },
    );
    expect(result).toEqual({ ok: true, score: 5, inputTokens: 420, outputTokens: 6 });
    expect(String(fetchFn.mock.calls[0][0])).toContain('rule=card-mobile-new-small-2x-auto');
  });

  it('fails softly when the photo or the model answer is unusable', async () => {
    const noPhoto = vi.fn(async () => new Response('x', { status: 404 }));
    expect(await scoreListingAppeal({ title: 't', photoUrl: 'https://images.sbito.it/x' }, { apiKey: 'k', fetchFn: noPhoto as unknown as typeof fetch })).toEqual({ ok: false, error: 'photo_unavailable' });
    const garbage = vi.fn(async (url: string | URL | Request) =>
      String(url).startsWith('https://images.sbito.it') ? image() : Response.json({ candidates: [{ content: { parts: [{ text: 'hello' }] } }] }),
    );
    expect(await scoreListingAppeal({ title: 't', photoUrl: 'https://images.sbito.it/x' }, { apiKey: 'k', fetchFn: garbage as unknown as typeof fetch })).toEqual({ ok: false, error: 'unparsable' });
  });

  const run = (photoUrl: string, fetchFn: (url: string) => Response) => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const result = scoreListingAppeal({ title: 't', photoUrl }, {
      apiKey: 'k',
      fetchFn: (async (url: string, init?: RequestInit) => (calls.push([String(url), init]), fetchFn(String(url)))) as unknown as typeof fetch,
    });
    return { result, calls };
  };
  const model = () => Response.json({ candidates: [{ content: { parts: [{ text: '{"score": 3}' }] } }] });
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

  it('requests nothing for a photo on an unknown host', async () => {
    const { result, calls } = run('https://example.org/x.jpg', image);
    expect(await result).toEqual({ ok: false, skipped: true, error: 'photo_host_unknown' });
    expect(calls).toEqual([]);
  });

  it('follows a redirect on the same host', async () => {
    const { result, calls } = run('https://images1.vinted.net/a.jpg', (url) =>
      url.endsWith('/a.jpg') ? redirect('/b.jpg') : url.endsWith('/b.jpg') ? image() : model(),
    );
    expect(await result).toMatchObject({ ok: true, score: 3 });
    expect(calls[0][1]?.redirect).toBe('manual');
    expect(calls[1][0]).toBe('https://images1.vinted.net/b.jpg');
  });

  it.each(['https://example.org/x.jpg', 'http://127.0.0.1/x', 'https://images.sbito.it/x', 'http://images1.vinted.net/b.jpg'])(
    'does not follow a redirect to %s',
    async (location) => {
      const { result, calls } = run('https://images1.vinted.net/a.jpg', () => redirect(location));
      expect(await result).toEqual({ ok: false, error: 'photo_unavailable' });
      expect(calls).toHaveLength(1);
    },
  );

  it('gives up on a redirect loop', async () => {
    const { result, calls } = run('https://images1.vinted.net/a.jpg', () => redirect('/a.jpg'));
    expect(await result).toEqual({ ok: false, error: 'photo_unavailable' });
    expect(calls.length).toBeLessThanOrEqual(4);
  });
});

describe('scoreUnscoredListings', () => {
  it('counts a listing with a photo on an unknown host as skipped, and scores the rest', async () => {
    const rows = [
      { id: '1', title: 'a', category: null, photo_url: 'https://example.org/x.jpg' },
      { id: '2', title: 'b', category: null, photo_url: 'https://images.sbito.it/x' },
    ];
    const updated: string[] = [];
    const query: Record<string, unknown> = {};
    for (const step of ['select', 'is', 'eq', 'gt', 'not', 'order']) query[step] = () => query;
    query.limit = async () => ({ data: rows, error: null });
    query.update = () => ({ eq: async (_: string, id: string) => (updated.push(id), { error: null }) });
    const fetchFn = async (url: string) =>
      url.startsWith('https://images.sbito.it')
        ? new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/jpeg' } })
        : Response.json({ candidates: [{ content: { parts: [{ text: '{"score": 3}' }] } }] });
    const summary = await scoreUnscoredListings({ from: () => query } as unknown as SupabaseClient, {
      apiKey: 'k',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(summary).toMatchObject({ scored: 1, failed: 0, skipped: 1 });
    expect(updated).toEqual(['2']);
  });
});
