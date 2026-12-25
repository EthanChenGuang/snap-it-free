import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const order: string[] = [];
const authSignOut = vi.fn(async (_options?: object) => void order.push('signed out'));
const unsubscribePush = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: authSignOut } }) }));
vi.mock('@/lib/pwa/usePushSubscribe', () => ({ unsubscribePush }));
const { signOut } = await import('./sign-out');

beforeEach(() => {
  order.length = 0;
  authSignOut.mockClear();
});

describe('signOut', () => {
  it('removes the push device first, while the session can still do it', async () => {
    unsubscribePush.mockImplementationOnce(async () => void order.push('device removed'));
    await signOut({ scope: 'local' });
    expect(order).toEqual(['device removed', 'signed out']);
    expect(authSignOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('signs out when the removal fails or never ends', async () => {
    unsubscribePush.mockRejectedValueOnce(new Error('offline'));
    await signOut();
    expect(order).toEqual(['signed out']);

    vi.useFakeTimers();
    unsubscribePush.mockReturnValueOnce(new Promise(() => {}));
    const done = signOut();
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    vi.useRealTimers();
    expect(order).toEqual(['signed out', 'signed out']);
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
