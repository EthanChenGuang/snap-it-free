import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { MARKETING_CONSENT_TEXT, MARKETING_CONSENT_TEXT_VERSION } from '@/lib/marketing/consent-text';
import { getMessages, type AppLanguage } from '@/messages';
import { MarketingEmailsSection } from './MarketingEmailsSection';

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
const signedInAs = (id: string | null) =>
  act(async () => {
    session.user = id ? { id } : null;
    session.listeners.forEach((changed) => changed());
  });

type Answer = Response | Promise<Response>;
const stored = (granted: boolean) => jsonResponse(200, { stored: true, granted });
const choice = (granted: boolean, available = true) => jsonResponse(200, { available, granted });
/** `read` and `save` answer each request; returns the bodies that were sent. */
function server(read: () => Answer, save: (granted: boolean) => Answer = stored) {
  const sent: Array<Record<string, unknown>> = [];
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') return read();
    const body = JSON.parse(String(init.body));
    sent.push(body);
    return save(body.granted);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}
const open = async (language: AppLanguage = 'en') => {
  const page = await render(<MarketingEmailsSection />, language);
  await flush();
  return page;
};
const toggle = (page: HTMLElement) => page.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const alertText = (page: HTMLElement) => page.querySelector('[role="alert"]')?.textContent ?? null;
const settled = async () => {
  await flush();
  await flush();
};
const { marketing } = getMessages('en').settings;

beforeEach(() => {
  session.user = { id: 'user-1' };
  vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'true');
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('MarketingEmailsSection', () => {
  it('shows and requests nothing with the flag off, or signed out', async () => {
    const { fetchMock } = server(() => choice(true));
    vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', '');
    expect((await open()).innerHTML).toBe('');
    vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'true');
    session.user = null;
    expect((await open()).innerHTML).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not there while 049 is missing', async () => {
    server(() => choice(false, false));
    expect((await open()).innerHTML).toBe('');
  });

  it.each<AppLanguage>(['en', 'it', 'zh'])('shows the approved words and the stored choice, and withdraws (%s)', async (language) => {
    const { sent } = server(() => choice(true));
    const page = await open(language);
    expect(toggle(page).getAttribute('aria-label')).toBe(MARKETING_CONSENT_TEXT[language]);
    expect(page.querySelector('h2')!.textContent).toBe(getMessages(language).settings.marketing.sectionTitle);
    expect(toggle(page).checked).toBe(true);
    await click(toggle(page));
    await settled();
    expect(sent).toEqual([{ granted: false, language, source: 'settings', userId: 'user-1', textVersion: MARKETING_CONSENT_TEXT_VERSION }]);
    expect(toggle(page).checked).toBe(false);
    expect(toggle(page).disabled).toBe(false);
    expect(alertText(page)).toBeNull();
  });

  it('is locked while reading and while saving, and moves at once', async () => {
    let answer = (_: Response) => {};
    const wait = () => new Promise<Response>((resolve) => (answer = resolve));
    server(wait, wait);
    const page = await open();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, true]);
    answer(choice(false));
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, false]);
    await click(toggle(page));
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([true, true]);
    answer(stored(true));
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([true, false]);
  });

  it.each([true, false])('goes back when saving fails, and can be tried again (was %s)', async (was) => {
    let works = false;
    server(() => choice(was), (granted) => (works ? stored(granted) : jsonResponse(503, { stored: false, reason: 'failed' })));
    const page = await open();
    await click(toggle(page));
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([was, false]);
    expect(alertText(page)).toBe(marketing.saveError);
    works = true;
    await click(toggle(page));
    await settled();
    expect(toggle(page).checked).toBe(!was);
    expect(alertText(page)).toBeNull();
  });

  const UNCERTAIN: Array<[string, () => Answer]> = [
    ['no answer', () => Promise.reject(new Error('no answer'))],
    ['a failed write', () => jsonResponse(503, { stored: false, reason: 'failed' })],
    ['a page of the host', () => new Response('<html>', { status: 504 })],
  ];
  it.each(UNCERTAIN.flatMap(([name, answer]) => [true, false].map((arrives) => [name, arrives, answer] as const)))('after %s it shows what is stored (the change arrived: %s)', async (_name, arrives, answer) => {
    let granted = true;
    server(() => choice(granted), (next) => {
      if (arrives) granted = next;
      return answer();
    });
    const page = await open();
    await click(toggle(page));
    await settled();
    expect(toggle(page).checked).toBe(!arrives);
    expect(alertText(page)).toBe(arrives ? null : marketing.saveError);
  });

  it.each(UNCERTAIN)('claims nothing when after %s the stored choice cannot be read either', async (_name, answer) => {
    let readable = true;
    server(() => (readable ? choice(true) : jsonResponse(503, {})), () => {
      readable = false;
      return answer();
    });
    const page = await open();
    await click(toggle(page));
    await settled();
    expect(toggle(page)).toBeNull();
    expect(alertText(page)).toBe(marketing.loadError);
  });

  it.each(['limited', 'not_production', 'switched_off', 'draft_wording', 'not_ready', 'old_wording'])('believes a certain refusal without asking again (%s)', async (reason) => {
    const { fetchMock } = server(() => choice(false), () => jsonResponse(503, { stored: false, reason }));
    const page = await open();
    await click(toggle(page));
    await settled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(toggle(page).checked).toBe(false);
  });

  it('names its person when reading', async () => {
    const { fetchMock } = server(() => choice(true));
    await open();
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('x-user-id')).toBe('user-1');
  });

  describe('after the switch-off', () => {
    beforeEach(() => void vi.stubEnv('NEXT_PUBLIC_MARKETING_CHOICE_ENABLED', 'withdraw'));

    it('is there only for people who have agreed, and lets them withdraw but not agree', async () => {
      server(() => choice(false));
      expect((await open()).innerHTML).toBe('');
      const { sent } = server(() => choice(true));
      const page = await open();
      expect([toggle(page).checked, toggle(page).disabled]).toEqual([true, false]);
      await click(toggle(page));
      await settled();
      expect(sent).toMatchObject([{ granted: false }]);
      expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, true]);
    });

    it('offers a retry when it cannot tell', async () => {
      let works = false;
      server(() => (works ? choice(true) : jsonResponse(503, {})));
      const page = await open();
      expect(alertText(page)).toBe(marketing.loadError);
      works = true;
      await click(byText(page, 'button', getMessages('en').favorites.retry));
      await settled();
      expect([toggle(page).checked, toggle(page).disabled]).toEqual([true, false]);
    });
  });

  it('names the daily limit on agreeing, and leaves withdrawing alone', async () => {
    server(() => choice(false), () => jsonResponse(429, { stored: false, reason: 'limited' }));
    const page = await open();
    await click(toggle(page));
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, false]);
    expect(alertText(page)).toBe(marketing.limited);
  });

  it('goes back without an error for a yes in a preview, but never hides that a no was not stored', async () => {
    let was = false;
    server(() => choice(was), () => jsonResponse(200, { stored: false, reason: 'not_production' }));
    let page = await open();
    await click(toggle(page));
    await settled();
    expect([toggle(page).checked, alertText(page)]).toEqual([false, null]);
    was = true;
    page = await open();
    await click(toggle(page));
    await settled();
    expect([toggle(page).checked, alertText(page)]).toEqual([true, marketing.saveError]);
  });

  it('offers to read again instead of a dead switch', async () => {
    let works = false;
    server(() => (works ? choice(true) : jsonResponse(503, {})));
    const page = await open();
    expect(toggle(page)).toBeNull();
    expect(alertText(page)).toBe(marketing.loadError);
    works = true;
    await click(byText(page, 'button', getMessages('en').favorites.retry));
    await settled();
    expect(toggle(page).checked).toBe(true);
    expect(alertText(page)).toBeNull();
  });

  it('follows the person: a late answer to the previous one changes nothing', async () => {
    const answers: Array<(response: Response) => void> = [];
    server(() => new Promise<Response>((resolve) => answers.push(resolve)));
    const page = await open();
    await signedInAs('user-2');
    await flush();
    answers[0](choice(true));
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, true]);
    answers[1](choice(false));
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, false]);
    await signedInAs(null);
    expect(page.innerHTML).toBe('');
  });

  it('waits for a change on its way when the person comes back to Settings', async () => {
    let granted = true;
    let release = () => {};
    server(() => choice(granted), async (next) => {
      await new Promise<void>((resolve) => (release = resolve));
      granted = next;
      return stored(next);
    });
    await click(toggle(await open()));
    await cleanup();
    const page = await open();
    expect(toggle(page).disabled).toBe(true);
    release();
    await settled();
    await settled();
    expect([toggle(page).checked, toggle(page).disabled]).toEqual([false, false]);
  });
});
