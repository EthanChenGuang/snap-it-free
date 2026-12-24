import { describe, expect, it, vi } from 'vitest';
import { getMessages } from '@/messages';

const { startConversationForListing } = vi.hoisted(() => ({ startConversationForListing: vi.fn() }));
vi.mock('@/lib/supabase/auth', () => ({ requireAuth: async () => ({ id: 'user-1' }) }));
vi.mock('@/lib/messages/conversation-actions', () => ({ startConversationForListing, listConversationsForUser: vi.fn() }));

import { POST } from './route';

const start = () =>
  POST(
    new Request('http://localhost/api/messages/conversations', {
      method: 'POST',
      body: JSON.stringify({ listingId: '637fea62-16f8-4f84-bce0-7ae7c02140b6' }),
    }),
  );

describe('POST /api/messages/conversations', () => {
  it('shows the usual message when the database reports the hourly limit', async () => {
    startConversationForListing.mockRejectedValue(new Error('Rate limit exceeded: max 5 conversations per hour'));
    const res = await start();
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: getMessages('zh').dm.rateLimit });
  });

  it('still reports other errors as failures', async () => {
    startConversationForListing.mockRejectedValue(new Error('connection lost'));
    expect((await start()).status).toBe(500);
  });
});
