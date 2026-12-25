import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AuthRetryableFetchError } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const order: string[] = [];
let session: object | null = {};
const getSession = vi.fn(async (): Promise<{ data: { session: object | null }; error: Error | null }> => ({ data: { session }, error: null }));
const authSignOut = vi.fn(async (_options?: object): Promise<{ error: Error | null }> => {
  order.push('signed out');
  session = null;
  return { error: null };
});
const unsubscribePush = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: authSignOut, getSession } }) }));
vi.mock('@/lib/pwa/usePushSubscribe', () => ({ unsubscribePush }));
const { signOut } = await import('./sign-out');

beforeEach(() => {
  order.length = 0;
  session = {};
  unsubscribePush.mockReset().mockResolvedValue(true);
  authSignOut.mockClear();
});

describe('signOut', () => {
  it('removes the push device first, while the session can still do it', async () => {
    unsubscribePush.mockImplementationOnce(async () => void order.push('device removed'));
    expect(await signOut({ scope: 'local' })).toBe(true);
    expect(order).toEqual(['device removed', 'signed out']);
    expect(authSignOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('signs out when the removal fails or never ends', async () => {
    unsubscribePush.mockRejectedValueOnce(new Error('offline'));
    await signOut();
    expect(order).toEqual(['signed out']);

    session = {};
    vi.useFakeTimers();
    unsubscribePush.mockReturnValueOnce(new Promise(() => {}));
    const done = signOut();
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    vi.useRealTimers();
    expect(order).toEqual(['signed out', 'signed out']);
  });

  it('offline with an expired session: says so and leaves push on', async () => {
    getSession.mockResolvedValueOnce({ data: { session: null }, error: new AuthRetryableFetchError('offline', 0) });
    expect(await signOut()).toBe(false);
    expect(unsubscribePush).not.toHaveBeenCalled();
    expect(authSignOut).not.toHaveBeenCalled();
  });

  it('waits only a few seconds for a session that cannot be renewed', async () => {
    getSession.mockReturnValueOnce(new Promise(() => {}));
    vi.useFakeTimers();
    const result = signOut();
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    expect(await result).toBe(false);
    expect(unsubscribePush).not.toHaveBeenCalled();
  });

  it('is false only when the session is still there', async () => {
    authSignOut.mockResolvedValueOnce({ error: new Error('refused') });
    expect(await signOut()).toBe(false);
    authSignOut.mockImplementationOnce(async () => ((session = null), { error: new Error('500') }));
    expect(await signOut()).toBe(true);
  });

  it('is the only way to sign out in the app', () => {
    const direct = ['app', 'components', 'lib'].flatMap((folder) =>
      (readdirSync(folder, { recursive: true }) as string[])
        .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
        .map((file) => path.join(folder, file))
        .filter((file) => readFileSync(file, 'utf8').includes('auth.signOut(')),
    );
    expect(direct).toEqual([path.join('lib', 'auth', 'sign-out.ts')]);
  });
});
