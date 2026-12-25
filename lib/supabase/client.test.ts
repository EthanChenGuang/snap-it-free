import { afterEach, expect, it, vi } from 'vitest';

let options: { global: { fetch: typeof fetch } };
vi.mock('@supabase/ssr', () => ({ createBrowserClient: (_url: string, _key: string, given: typeof options) => void (options = given) }));
vi.mock('./env', () => ({ requireSupabaseEnv: () => ({ url: 'https://db.example', anonKey: 'key' }) }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('gives up a logout request that is never answered, and leaves other requests alone', async () => {
  const { createClient } = await import('./client');
  createClient();
  const never = vi.fn((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))),
  );
  vi.stubGlobal('fetch', never);
  vi.useFakeTimers();
  const logout = expect(options.global.fetch('https://db.example/auth/v1/logout?scope=global', { method: 'POST' })).rejects.toThrow('aborted');
  await vi.advanceTimersByTimeAsync(5000);
  await logout;

  void options.global.fetch('https://db.example/rest/v1/alerts');
  expect(never.mock.lastCall?.[1]).toBeUndefined();
});
