import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { writeAppPreferences } from '@/lib/settings/preferences';
import { useUnreadMatchCount } from '@/lib/alerts/useUnreadMatchCount';
import { useUnreadMessageCount } from '@/lib/messages/useUnreadMessageCount';
import { getMessages, type AppLanguage } from '@/messages';
import { AlertCreateSheet } from './AlertCreateSheet';
import { AccountSection } from './AccountSection';
import { NotificationsSection } from './NotificationsSection';
import { SettingsPageClient } from './SettingsPageClient';
import { ZonesSection } from './ZonesSection';

let pushActive: boolean | null;
let env: { pushSupported: boolean; iosNonStandalone: boolean };
const openInstallGuide = vi.fn();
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
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({}), usePathname: () => '/settings' }));
vi.mock('@/lib/messages/inbox-read-state', async (original) => ({ ...(await original<object>()), countUnreadConversations: (list: unknown[]) => list.length }));
vi.mock('@/lib/pwa/usePushClientEnv', () => ({ usePushClientEnv: () => ({ hydrated: true, ...env }) }));
vi.mock('@/components/providers/PwaOnboardingProvider', () => ({ usePwaOnboarding: () => ({ openInstallGuide }) }));
vi.mock('@/lib/pwa/usePushSubscribe', () => ({
  getPushSubscriptionActive: async () => pushActive,
  requestPushPermissionAndSubscribe: vi.fn(),
  unsubscribePush: async () => false,
}));

const onPush = vi.fn();
const QUIET = { dndEnabled: true, quietStart: '22:00', quietEnd: '08:00' };
const alert = { id: 'a', keyword: 'letto', zone: null, city: null, enabled: true, created_at: '2026-12-25T00:00:00Z' };
const type = (input: Element, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => {
  session.user = { id: 'user-1' };
  env = { pushSupported: true, iosNonStandalone: false };
  pushActive = true;
  onPush.mockClear();
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'key');
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('NotificationsSection', () => {
  it('tells a visitor to sign in, and offers the iPhone guide also after it was dismissed', async () => {
    session.user = null;
    const { settings } = getMessages('en');
    expect((await render(<NotificationsSection onPushActiveChange={onPush} />)).textContent).toContain(settings.alerts.signInPrompt);
    env = { pushSupported: false, iosNonStandalone: true };
    const container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    expect(container.textContent).toContain(settings.push.iosDisabled);
    await click(container.querySelector('button'));
    expect(openInstallGuide).toHaveBeenCalledOnce();
  });

  it('saves quiet hours one after the other and skips a half-typed time', async () => {
    const sent: string[] = [];
    let release = () => {};
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return jsonResponse(200, QUIET);
      sent.push(JSON.parse(String(init.body)).quietStart);
      if (sent.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return jsonResponse(200, {});
    }));
    const container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    const start = container.querySelector('input[type="time"]')!;
    await type(start, '21:00');
    await type(start, '');
    await type(start, '21:45');
    expect(sent).toEqual(['21:00']);
    release();
    await flush();
    expect(sent).toEqual(['21:00', '21:45']);
    expect(container.textContent).not.toContain(getMessages('en').settings.dnd.saveError);
  });

  it('saves a waiting change after the person left Settings, and shows it when they come back', async () => {
    let stored = QUIET;
    let release = () => {};
    let saves = 0;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return jsonResponse(200, stored);
      saves += 1;
      if (saves === 1) await new Promise<void>((resolve) => (release = resolve));
      stored = JSON.parse(String(init.body));
      return jsonResponse(200, {});
    }));
    let container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    const [start, end] = container.querySelectorAll('input[type="time"]');
    await type(start, '21:00');
    await type(end, '09:30');
    await cleanup();
    container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    release();
    await flush();
    await flush();
    expect(stored).toMatchObject({ quietStart: '21:00', quietEnd: '09:30' });
    expect([...container.querySelectorAll<HTMLInputElement>('input[type="time"]')].map((input) => input.value)).toEqual(['21:00', '09:30']);
  });

  it.each([
    ['stored all the same', true],
    ['not stored', false],
  ])('without an answer it shows what is stored (%s)', async (_name, arrives) => {
    let stored = QUIET;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return jsonResponse(200, stored);
      if (arrives) stored = JSON.parse(String(init.body));
      throw new Error('no answer');
    }));
    const container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    await type(container.querySelector('input[type="time"]')!, '21:00');
    await flush();
    expect(container.querySelector<HTMLInputElement>('input[type="time"]')!.value).toBe(arrives ? '21:00' : '22:00');
    expect(container.textContent?.includes(getMessages('en').settings.dnd.saveError)).toBe(!arrives);
  });

  it('says so when it cannot check whether push is on', async () => {
    pushActive = null;
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, QUIET)));
    const container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    expect(container.textContent).toContain(getMessages('en').settings.push.checkError);
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    expect(onPush).not.toHaveBeenCalledWith(false);
  });

  it('goes back to the stored quiet hours when saving fails, and shows none when they cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'PATCH' ? jsonResponse(500, {}) : jsonResponse(200, QUIET))));
    let container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    await type(container.querySelector('input[type="time"]')!, '20:00');
    await flush();
    expect(container.querySelector<HTMLInputElement>('input[type="time"]')!.value).toBe('22:00');
    expect(container.textContent).toContain(getMessages('en').settings.dnd.saveError);

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, {})));
    container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    expect(container.textContent).not.toContain(getMessages('en').settings.dnd.title);
  });

  it('reports whether push is on, and names the right problem when it cannot be turned off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, QUIET)));
    const container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    expect(onPush.mock.calls).toEqual([[null], [true]]);
    await click(container.querySelector('input[type="checkbox"]'));
    await flush();
    expect(container.textContent).toContain(getMessages('en').settings.push.unsubscribeError);
  });
});

describe('ZonesSection', () => {
  it.each<AppLanguage>(['zh', 'en', 'it'])('explains alerts in a browser without push (%s)', async (language) => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { alerts: [alert] })));
    const note = getMessages(language).settings.push.badgeFallbackNote;
    for (const [pushActive, shown] of [[false, true], [true, false], [null, false]] as const) {
      const container = await render(<ZonesSection pushActive={pushActive} />, language);
      await flush();
      expect(container.textContent).toContain('letto');
      expect(container.textContent?.includes(note)).toBe(shown);
    }
  });

  it('does not claim there are none when they cannot be read', async () => {
    const { settings } = getMessages('en');
    for (const answer of [async () => jsonResponse(500, {}), async () => Promise.reject(new Error('offline'))]) {
      vi.stubGlobal('fetch', vi.fn(answer));
      const container = await render(<ZonesSection />);
      await flush();
      expect(container.textContent).toContain(settings.alerts.loadError);
      expect(container.textContent).not.toContain(settings.zones.emptyTitle);
    }
  });
});

describe('a change of account on the page', () => {
  const pending = () => new Promise<Response>(() => {});

  it.each([
    ['slow', pending],
    ['refused', async () => jsonResponse(500, {})],
  ])('shows no alert of the previous person while the next answer is %s', async (name, answer) => {
    const { settings } = getMessages('en');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { alerts: [alert] })));
    const container = await render(<ZonesSection />);
    await flush();
    expect(container.textContent).toContain('letto');

    vi.stubGlobal('fetch', vi.fn(answer));
    for (const direct of [false, true]) {
      if (!direct) await signedInAs(null);
      if (!direct) expect(container.textContent).not.toContain('letto');
      await signedInAs('user-2');
      await flush();
      expect(container.textContent).not.toContain('letto');
      expect(container.textContent).not.toContain(settings.zones.emptyTitle);
      expect(container.textContent).toContain(name === 'slow' ? settings.profileLoading : settings.alerts.loadError);
    }
  });

  it('ignores a late answer to the previous person', async () => {
    let answer = (_: Response) => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    const container = await render(<ZonesSection />);
    const late = answer;
    await signedInAs('user-2');
    late(jsonResponse(200, { alerts: [alert] }));
    await flush();
    expect(container.textContent).not.toContain('letto');
    answer(jsonResponse(200, { alerts: [] }));
    await flush();
    expect(container.textContent).toContain(getMessages('en').settings.zones.emptyTitle);
  });

  it('names the person whose quiet hours it saves, so that the server can refuse them for the next one', async () => {
    const sent: string[] = [];
    let release = () => {};
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'PATCH') return jsonResponse(200, QUIET);
      const { quietStart, userId } = JSON.parse(String(init.body));
      sent.push(`${userId} ${quietStart}`);
      if (sent.length === 1) await new Promise<void>((resolve) => (release = resolve));
      return jsonResponse(200, {});
    }));
    const container = await render(<NotificationsSection onPushActiveChange={onPush} />);
    await flush();
    const start = container.querySelector('input[type="time"]')!;
    await type(start, '20:00');
    await type(start, '19:00');
    await signedInAs('user-2');
    release();
    await flush();
    expect(sent).toEqual(['user-1 20:00', 'user-1 19:00']);
    expect(container.querySelector<HTMLInputElement>('input[type="time"]')!.value).toBe('22:00');
  });

  it('takes back the first of the two taps that delete the account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { activeClaims: 0 })));
    const { account } = getMessages('en').settings;
    const container = await render(<AccountSection />);
    await click(container.querySelector('button'));
    expect(container.textContent).toContain(account.confirmDelete);
    await signedInAs('user-2');
    expect(container.textContent).not.toContain(account.confirmDelete);
  });

  it.each([
    ['matches', useUnreadMatchCount, () => ({ count: 3 })],
    ['messages', useUnreadMessageCount, () => ({ conversations: [{ id: 'c' }] })],
  ])('the badge counts no %s of the previous person', async (_name, useCount, body) => {
    const Badge = () => <p>{useCount().count}</p>;
    let answer = (_: Response) => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    const container = await render(<Badge />);
    const late = answer;
    await signedInAs('user-2');
    late(jsonResponse(200, body()));
    await flush();
    expect(container.textContent).toBe('0');
    answer(jsonResponse(200, body()));
    await flush();
    expect(container.textContent).not.toBe('0');
    await signedInAs('user-3');
    expect(container.textContent).toBe('0');
  });
});

describe('changing an alert', () => {
  const act1 = async (container: HTMLElement, name: string) => {
    await click(container.querySelector(`button[aria-label="${getMessages('en').settings.zones.menuLabel}"]`));
    await click(byText(container, 'button', name));
  };
  const { zones, alerts: copy } = getMessages('en').settings;

  it('shows a pause at once, without reading the list again, and locks the menu meanwhile', async () => {
    let answer = (_: Response) => {};
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? new Promise<Response>((resolve) => (answer = resolve)) : Promise.resolve(jsonResponse(200, { alerts: [alert] })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const container = await render(<ZonesSection />);
    await flush();
    await act1(container, zones.pause);
    expect(container.querySelector<HTMLButtonElement>(`button[aria-label="${zones.menuLabel}"]`)!.disabled).toBe(true);
    answer(jsonResponse(200, { alert: { ...alert, enabled: false } }));
    await flush();
    expect(container.textContent).toContain(zones.paused);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not let an older list undo a change', async () => {
    let answerList = (_: Response) => {};
    let lists = 0;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return Promise.resolve(jsonResponse(200, { alert: { ...alert, enabled: false } }));
      lists += 1;
      if (lists === 1) return Promise.resolve(jsonResponse(200, { alerts: [alert] }));
      if (lists === 2) return new Promise<Response>((resolve) => (answerList = resolve));
      return Promise.resolve(jsonResponse(200, { alerts: [{ ...alert, enabled: false }] }));
    }));
    const container = await render(<ZonesSection />);
    await flush();
    // Another language reads the list again.
    await act(async () => void writeAppPreferences({ language: 'it' }));
    const it = getMessages('it').settings.zones;
    await click(container.querySelector(`button[aria-label="${it.menuLabel}"]`));
    await click(byText(container, 'button', it.pause));
    await flush();
    answerList(jsonResponse(200, { alerts: [alert] }));
    await flush();
    expect(container.textContent).toContain(it.paused);
    expect(lists).toBe(3);
  });

  it.each([
    ['pause', { alerts: [{ ...alert, enabled: false }] }, zones.paused],
    ['delete', { alerts: [] }, zones.emptyTitle],
  ] as const)('%s without an answer shows what is stored', async (action, after, shown) => {
    vi.stubGlobal('confirm', () => true);
    for (const made of [true, false]) {
      let sent = false;
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method) return jsonResponse(200, sent && made ? after : { alerts: [alert] });
        sent = true;
        throw new Error('no answer');
      }));
      const container = await render(<ZonesSection />);
      await flush();
      await act1(container, zones[action]);
      await flush();
      expect(container.textContent?.includes(shown)).toBe(made);
      expect(container.textContent?.includes(action === 'pause' ? copy.updateError : copy.deleteError)).toBe(!made);
    }
  });

  it('treats an alert that is already gone as deleted', async () => {
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE' ? jsonResponse(404, {}) : jsonResponse(200, { alerts: [alert] }),
    ));
    const container = await render(<ZonesSection />);
    await flush();
    await act1(container, zones.delete);
    await flush();
    expect(container.textContent).toContain(zones.emptyTitle);
    expect(container.textContent).not.toContain(copy.deleteError);
  });
});

describe('the Settings page', () => {
  it('shows notifications and alerts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { alerts: [alert], matches: [], ...QUIET })));
    const container = await render(<SettingsPageClient />);
    await flush();
    const { settings } = getMessages('en');
    expect(container.textContent).toContain(settings.push.title);
    expect(container.textContent).toContain(settings.zones.sectionTitle);
    expect(container.textContent).toContain('letto');
  });
});

describe('AlertCreateSheet', () => {
  it('opens without the error of an earlier try', async () => {
    let fail = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise((_, reject) => (fail = () => reject(new Error('offline'))))));
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    let setOpen = (_: boolean) => {};
    function Form() {
      const [open, set] = useState(true);
      setOpen = set;
      return <AlertCreateSheet open={open} onOpenChange={() => {}} onCreated={() => {}} />;
    }
    await render(<Form />);
    await type(document.querySelector('input[type="text"]')!, 'letto');
    await click(document.querySelector('button[type="submit"]'));
    await act(async () => setOpen(false));
    fail();
    await flush();
    await act(async () => setOpen(true));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the limit in the language of the person, whatever the server says', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(422, { error: getMessages('zh').settings.alerts.limitReached })));
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    await render(<AlertCreateSheet open onOpenChange={() => {}} onCreated={() => {}} />, 'it');
    await flush();
    await type(document.querySelector('input[type="text"]')!, 'letto');
    await click(document.querySelector('button[type="submit"]'));
    await flush();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(getMessages('it').settings.alerts.limitReached);
  });
});
