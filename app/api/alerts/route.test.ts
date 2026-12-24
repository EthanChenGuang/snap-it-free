import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/messages';

const { insertAlert, updateAlertRow } = vi.hoisted(() => ({ insertAlert: vi.fn(), updateAlertRow: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ eq: async () => ({ count: 4, error: null }) }) }) }),
  }),
}));
vi.mock('@/lib/alerts/db', () => ({
  insertAlert,
  updateAlertRow,
  selectUserAlerts: vi.fn(),
  selectAlertById: async () => ({ data: { keyword: 'sedia', enabled: false }, error: null }),
}));

import { PATCH } from './[id]/route';
import { POST } from './route';

const request = (method: string, body: unknown) =>
  new Request('http://localhost/api/alerts', { method, body: JSON.stringify(body) });

describe.each([
  ['creating', insertAlert, () => POST(request('POST', { keyword: 'sedia' }))],
  ['enabling', updateAlertRow, () => PATCH(request('PATCH', { enabled: true }), { params: Promise.resolve({ id: 'a' }) })],
])('%s an alert', (_, write, send) => {
  beforeEach(() => write.mockReset());

  it('shows the usual message when the database reports the limit', async () => {
    write.mockResolvedValue({ data: null, error: 'Alert limit reached: max 5 enabled alerts' });
    const res = await send();
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: getMessages('zh').settings.alerts.limitReached });
  });

  it('still reports other errors as failures', async () => {
    write.mockResolvedValue({ data: null, error: 'connection lost' });
    expect((await send()).status).toBe(500);
  });
});
