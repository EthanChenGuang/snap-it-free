import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byText, cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { getMessages } from '@/messages';
import { AccountSection } from './AccountSection';

const { account } = getMessages('en').settings;
vi.mock('@/lib/auth/sign-out', () => ({ signOut: async () => true }));
vi.mock('@/lib/auth/useAuthSession', () => ({ useAuthSession: () => ({ user: { id: 'a' }, email: 'a@example.test', loading: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));

let deletion: Response;
beforeEach(() => {
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? deletion : jsonResponse(200, { activeClaims: 0 })));
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
});

async function deleteAccount() {
  const page = await render(<AccountSection />);
  localStorage.setItem('shoumanwu_browse_center', '{"lat":45.4,"lng":12.3}');
  await click(byText(page, 'button', account.deleteButton));
  await click(byText(page, 'button', account.confirmDelete));
  await flush();
}

it('deleting the account clears the chosen place in this browser', async () => {
  deletion = jsonResponse(200, { ok: true });
  await deleteAccount();
  expect(localStorage.getItem('shoumanwu_browse_center')).toBeNull();
});

it('keeps it when the deletion failed', async () => {
  deletion = jsonResponse(500, {});
  await deleteAccount();
  expect(localStorage.getItem('shoumanwu_browse_center')).not.toBeNull();
});
