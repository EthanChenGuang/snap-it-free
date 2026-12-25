import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, jsonResponse, render } from '@/components/test/render';
import { getMessages } from '@/messages';
import { SettingsPageClient } from './SettingsPageClient';

const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock('@/lib/auth/useAuthSession', () => ({
  useAuthSession: () => ({ user: session.user, email: session.user && 'a@example.test', loading: false }),
}));
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/settings', useSearchParams: () => new URLSearchParams() }));

vi.mock('@/components/providers/PwaOnboardingProvider', () => ({ usePwaOnboarding: () => ({ openInstallGuide() {}, needsInstall: false, isDismissed: false }) }));

beforeEach(() => vi.stubGlobal('fetch', async () => jsonResponse(500, {})));
afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
});

it.each([
  ['en', null], ['it', null], ['zh', null], ['en', { id: 'a' }],
] as const)('Settings ends with contact, privacy and terms (%s, %j)', async (language, user) => {
  session.user = user;
  const page = await render(<SettingsPageClient />, language);
  const { privacy, terms } = getMessages(language);
  const links = [...page.querySelectorAll('a')].slice(-3).map((link) => [link.getAttribute('href'), link.textContent]);
  expect(links).toEqual([
    ['mailto:support@laoxiang.app', expect.stringContaining(`${privacy.contactTitle}support@laoxiang.app`)],
    ['/privacy', expect.stringContaining(privacy.title)],
    ['/terms', expect.stringContaining(terms.title)],
  ]);
});
