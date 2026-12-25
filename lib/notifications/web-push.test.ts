import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendNotification = vi.fn();
vi.mock('web-push', () => ({ default: { setVapidDetails: vi.fn(), sendNotification } }));

const removed = vi.fn(async () => ({ error: null }));
const supabase = { from: () => ({ delete: () => ({ eq: removed }) }) } as never;
const device = { id: 'device-1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' };

beforeEach(() => {
  removed.mockClear();
  for (const name of ['VAPID_SUBJECT', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) vi.stubEnv(name, 'test');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sendMatchNotification', () => {
  it.each([[404, 1], [410, 1], [429, 0], [500, 0]])('after answer %i removes the device %i times', async (statusCode, times) => {
    const { sendMatchNotification } = await import('./web-push');
    sendNotification.mockRejectedValueOnce({ statusCode });
    await sendMatchNotification(supabase, device, { title: 't', body: 'b', url: '/' });
    expect(removed).toHaveBeenCalledTimes(times);
  });
});
