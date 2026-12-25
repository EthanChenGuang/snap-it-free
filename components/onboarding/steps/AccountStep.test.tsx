import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { MARKETING_CONSENT_TEXT, MARKETING_CONSENT_TEXT_VERSION } from '@/lib/marketing/consent-text';
import { getMessages, type AppLanguage } from '@/messages';
import { AccountStep } from './AccountStep';

const signIn = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ user: null as { id: string } | null, listeners: new Set<() => void>() }));
vi.mock('@/lib/auth/useAuthSession', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useAuthSession: () => ({
      user: useSyncExternalStore((changed) => (session.listeners.add(changed), () => session.listeners.delete(changed)), () => session.user),
      email: null,
      loading: false,
    }),
  };
});
vi.mock('@/lib/auth/use-oauth-sign-in', () => ({ useOAuthSignIn: () => ({ signIn, isBusy: false }) }));
vi.mock('@/components/ui/toaster', () => ({ toast, LONG_TOAST_MS: 6000 }));

const signedInAs = (id: string | null) =>
  act(async () => {
    session.user = id ? { id } : null;
    session.listeners.forEach((changed) => changed());
  });

const onContinue = vi.fn();
const open = async (language: AppLanguage = 'en') => {
  const page = await render(
    <AccountStep copy={getMessages(language).onboarding.account} onBeforeRedirect={() => {}} onContinue={onContinue} />,
    language,
  );
  await flush();
  return page;
};
const box = (page: HTMLElement) => page.querySelector<HTMLInputElement>('input[type="checkbox"]');
const goOn = (page: HTMLElement) => click(page.querySelector('[data-testid="account-continue"]'));

/** Answers a read with `choice`, and collects what is sent. */
function server(choice: unknown, save: () => Response | Promise<Response> = () => jsonResponse(200, { stored: true, granted: true })) {
  const sent: unknown[] = [];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return choice instanceof Response ? choice.clone() : jsonResponse(200, choice);
    sent.push(JSON.parse(String(init.body)));
    return save();
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}

beforeEach(() => {
  session.user = null;
  vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'true');
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('asks for no marketing emails and stores no answer about them while signed out', async () => {
  const { fetchMock } = server({ available: true, granted: false });
  const page = await open();
  expect(box(page)).toBeNull();
  await click(page.querySelector('[data-testid="account-google"]'));
  expect(signIn).toHaveBeenCalledWith('google');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(Object.keys(localStorage).filter((key) => key.includes('marketing'))).toEqual([]);
});

describe('the marketing choice after sign-in', () => {
  beforeEach(() => {
    session.user = { id: 'user-1' };
  });

  it.each(['', 'false', '1', 'withdraw'])('shows and requests nothing with the flag at "%s"', async (flag) => {
    vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', flag);
    const { fetchMock } = server({ available: true, granted: false });
    const page = await open();
    expect(box(page)).toBeNull();
    await goOn(page);
    expect(onContinue).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each<AppLanguage>(['en', 'it', 'zh'])('starts unticked with the approved words, and records nothing when left alone (%s)', async (language) => {
    const { sent } = server({ available: true, granted: false });
    const page = await open(language);
    expect(box(page)!.checked).toBe(false);
    expect(box(page)!.closest('label')!.textContent!.replace(/\s/g, '')).toBe(MARKETING_CONSENT_TEXT[language].replace(/\s/g, ''));
    await goOn(page);
    expect(onContinue).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
  });

  it('goes on at once and records a tick in the background, for this person and in this language', async () => {
    let release = (_: Response) => {};
    const { sent } = server({ available: true, granted: false }, () => new Promise<Response>((resolve) => (release = resolve)));
    const page = await open('it');
    await click(box(page));
    expect(sent).toEqual([]);
    await goOn(page);
    expect(onContinue).toHaveBeenCalledOnce();
    expect(sent).toEqual([{ granted: true, language: 'it', source: 'onboarding', userId: 'user-1', textVersion: MARKETING_CONSENT_TEXT_VERSION }]);
    release(jsonResponse(200, { stored: true, granted: true }));
    await flush();
    expect(toast).not.toHaveBeenCalled();
  });

  it.each([
    ['already agreed', { available: true, granted: true }],
    ['049 is missing', { available: false, granted: false }],
    ['not readable', jsonResponse(503, { error: 'x' })],
    ['nonsense', 'x'],
  ])('shows no box and sends nothing when %s', async (_name, choice) => {
    const { sent } = server(choice);
    const page = await open();
    expect(box(page)).toBeNull();
    await goOn(page);
    expect(onContinue).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
  });

  const { choiceNotSaved } = getMessages('en').onboarding.account;
  const { limited } = getMessages('en').settings.marketing;
  it.each([
    ['refused', () => jsonResponse(503, { stored: false, reason: 'failed' }), choiceNotSaved],
    ['a preview', () => jsonResponse(200, { stored: false, reason: 'not_production' }), choiceNotSaved],
    ['no answer', () => Promise.reject(new Error('offline')), choiceNotSaved],
    ['the daily limit', () => jsonResponse(429, { stored: false, reason: 'limited' }), limited],
  ])('says so, long enough to read, when the tick was not recorded: %s', async (_name, save, text) => {
    server({ available: true, granted: false }, save);
    const page = await open();
    await click(box(page));
    await goOn(page);
    await flush();
    await flush();
    expect(onContinue).toHaveBeenCalledOnce();
    expect(toast.mock.calls).toEqual([[text, 'marketing-choice-error', 6000]]);
  });

  it('does not carry the tick over to the next person', async () => {
    const { sent } = server({ available: true, granted: false });
    const page = await open();
    await click(box(page));
    await signedInAs(null);
    expect(box(page)).toBeNull();
    await signedInAs('user-2');
    await flush();
    expect(box(page)!.checked).toBe(false);
    await goOn(page);
    expect(sent).toEqual([]);
  });
});
