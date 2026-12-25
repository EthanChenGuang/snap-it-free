import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, click, render } from '@/components/test/render';
import { getMessages } from '@/messages';
import { AccountStep } from './AccountStep';

const signIn = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth/useAuthSession', () => ({ useAuthSession: () => ({ user: null, email: null, loading: false }) }));
vi.mock('@/lib/auth/use-oauth-sign-in', () => ({ useOAuthSignIn: () => ({ signIn, isBusy: false }) }));

afterEach(cleanup);

it('asks for no marketing emails and stores no answer about them', async () => {
  const page = await render(
    <AccountStep copy={getMessages('en').onboarding.account} onBeforeRedirect={() => {}} onContinue={() => {}} />,
  );
  expect(page.querySelector('input[type="checkbox"]')).toBeNull();
  await click(page.querySelector('[data-testid="account-google"]'));
  expect(signIn).toHaveBeenCalledWith('google');
  expect(Object.keys(localStorage).filter((key) => key.includes('marketing'))).toEqual([]);
});
