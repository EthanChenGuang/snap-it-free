import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '@/lib/supabase/client';
import { fetchActiveListingsClient } from './client-queries';
import { PAGE_TIMEOUT_MS } from './page-retry';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

/** Real supabase-js on top of a stubbed network. */
const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answer = (status: number, body: string) =>
  Promise.resolve({ ok: status < 400, status, statusText: '', headers: new Headers(), text: async () => body } as Response);
const neverAnswer = (init: RequestInit) =>
  new Promise<Response>((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });

/** Starts a load and records how it ends, without leaving a rejection unhandled. */
function startLoad(signal?: AbortSignal) {
  const load = { outcome: 'pending' };
  fetchActiveListingsClient(signal).then(
    (rows) => (load.outcome = `${rows.length} rows`),
    (error: { message: string }) => (load.outcome = error.message),
  );
  return load;
}

describe('fetchActiveListingsClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'placeholder');
    network.mockReset();
    vi.stubGlobal('fetch', network);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([
    ['503', () => answer(503, '{"message":"down"}')],
    ['lost connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['200 with a broken body', () => answer(200, '<html>gateway</html>')],
  ])('sends exactly 3 requests when every answer is a %s', async (_, reply) => {
    network.mockImplementation(reply);
    const load = startLoad();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(network).toHaveBeenCalledTimes(3);
    expect(load.outcome).not.toBe('pending');
  });

  it('cancels a request that never answers and rejects at the time limit', async () => {
    network.mockImplementation((_, init) => neverAnswer(init));
    const load = startLoad();
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS.first - 1);
    expect(load.outcome).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(load.outcome).toContain('no answer');
    expect(network.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('cancels its request when the caller aborts', async () => {
    network.mockImplementation((_, init) => neverAnswer(init));
    const caller = new AbortController();
    const load = startLoad(caller.signal);
    await vi.advanceTimersByTimeAsync(10);
    caller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(network.mock.calls[0][1].signal?.aborted).toBe(true);
    expect(load.outcome).toContain('cancelled');
  });

  it('rejects at the time limit when a paid session refresh never answers', async () => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
    vi.mocked(createClient).mockReturnValue(
      createSupabaseClient('http://127.0.0.1:54321', 'placeholder', { accessToken: () => new Promise<string>(() => {}) }) as never,
    );
    const load = startLoad();
    await vi.advanceTimersByTimeAsync(PAGE_TIMEOUT_MS.first);
    expect(network).not.toHaveBeenCalled();
    expect(load.outcome).toContain('no answer');
  });
});
