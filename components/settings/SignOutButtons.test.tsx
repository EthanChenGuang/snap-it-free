import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byText, cleanup, click, flush, render } from '@/components/test/render';
import { SwitchAccountButton } from '@/components/onboarding/SwitchAccountButton';
import { PwaOnboardingProvider, usePwaOnboarding } from '@/components/providers/PwaOnboardingProvider';
import { getMessages } from '@/messages';
import { AccountHeaderSection } from './AccountHeaderSection';

const { settings } = getMessages('en');
const signOut = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/sign-out', () => ({ signOut }));
vi.mock('@/components/ui/toaster', () => ({ toast, LONG_TOAST_MS: 6000 }));
vi.mock('@/lib/auth/useAuthSession', () => ({ useAuthSession: () => ({ user: { id: 'a' }, email: 'a@example.test', loading: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/' }));
vi.mock('next/dynamic', () => ({ default: () => ({ open }: { open?: boolean }) => (open ? <p>guide</p> : null) }));

beforeEach(() => {
  signOut.mockReset();
  toast.mockReset();
});
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

it('Settings: the button shows that signing out is on its way, and a failure is told', async () => {
  let done = (_: boolean) => {};
  signOut.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
  const container = await render(<AccountHeaderSection />);
  const button = byText(container, 'button', settings.signOut) as HTMLButtonElement;
  await click(button);
  expect([button.disabled, button.textContent]).toEqual([true, settings.profileLoading]);
  done(false);
  await flush();
  expect(button.disabled).toBe(false);
  expect(toast).toHaveBeenCalledWith(settings.signOutError);
});

it('switching the account goes on only when the person is signed out', async () => {
  const onSignedOut = vi.fn();
  const container = await render(<SwitchAccountButton testId="switch" onSignedOut={onSignedOut} />);
  signOut.mockResolvedValueOnce(false);
  await click(container.querySelector('button'));
  await flush();
  expect(onSignedOut).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(settings.signOutError, undefined, 6000);
  signOut.mockResolvedValueOnce(true);
  await click(container.querySelector('button'));
  await flush();
  expect(onSignedOut).toHaveBeenCalledOnce();
});

it('the iPhone guide opens when asked for, also after "Continue without push"', async () => {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('iPhone');
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const Open = () => <button type="button" onClick={usePwaOnboarding().openInstallGuide} />;
  const container = await render(<PwaOnboardingProvider><Open /></PwaOnboardingProvider>);
  localStorage.setItem('shoumanwu_ios_push_dismissed', '1');
  await click(container.querySelector('button'));
  expect(container.textContent).toContain('guide');
  vi.unstubAllGlobals();
});
