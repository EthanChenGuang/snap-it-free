import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { message: string; code?: string } | null };
let answers: Answer[];
const calls: [string, ...unknown[]][] = [];
const builder: Record<string, unknown> = {
  then: (resolve: (value: Answer) => unknown) => Promise.resolve(answers.shift()!).then(resolve),
};
for (const name of ['select', 'eq', 'order', 'maybeSingle', 'upsert', 'insert', 'delete']) {
  builder[name] = (...args: unknown[]) => (calls.push([name, ...args]), builder);
}
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: () => builder }) }));

const tooFresh = { data: null, error: { code: 'PGRST303', message: 'JWT issued at future' } };
beforeEach(() => {
  calls.length = 0;
});

describe('GET /api/user/notification-prefs', () => {
  const read = async () => (await import('@/app/api/user/notification-prefs/route')).GET();

  it('answers an error when stored quiet hours cannot be read, not the defaults', async () => {
    answers = [{ data: null, error: { message: 'connection lost' } }];
    const response = await read();
    expect(response.status).toBe(500);
    expect(await response.json()).not.toHaveProperty('quietStart');
  });

  it('answers the defaults for a person without any, also when the token is too fresh at first', async () => {
    answers = [tooFresh, { data: null, error: null }];
    expect(await (await read()).json()).toEqual({ dndEnabled: false, quietStart: '22:00', quietEnd: '08:00' });
  });
});

it.each([
  ['the person themselves', 'user-1', 200],
  ['a page without a name', undefined, 200],
  ['somebody who signed out since', 'user-0', 409],
])('PATCH /api/user/notification-prefs from %s', async (_name, userId, status) => {
  answers = [{ data: null, error: null }];
  const { PATCH } = await import('@/app/api/user/notification-prefs/route');
  const body = JSON.stringify({ dndEnabled: true, quietStart: '21:00', quietEnd: '09:30', userId });
  expect((await PATCH(new Request('http://localhost', { method: 'PATCH', body }))).status).toBe(status);
  expect(calls.some(([name]) => name === 'upsert')).toBe(status === 200);
});

it('GET /api/alerts tries again when the token is too fresh', async () => {
  answers = [tooFresh, { data: [], error: null }];
  expect(await (await (await import('./route')).GET()).json()).toEqual({ alerts: [] });
});

it('POST /api/push/subscribe updates the stored device and never deletes it', async () => {
  answers = [{ data: null, error: null }];
  const { POST } = await import('@/app/api/push/subscribe/route');
  const response = await POST(new Request('http://localhost', {
    method: 'POST',
    body: JSON.stringify({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' }, locale: 'en' }),
  }));
  expect(response.status).toBe(201);
  expect(calls).toEqual([['upsert', expect.objectContaining({ user_id: 'user-1', endpoint: 'https://push.example/1' }), { onConflict: 'user_id,endpoint' }]]);
});
