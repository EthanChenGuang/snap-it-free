import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, click, flush, jsonResponse, render } from '@/components/test/render';
import { getMessages, type AppLanguage } from '@/messages';
import { AlertCreateSheet } from './AlertCreateSheet';
import { NotificationsSection } from './NotificationsSection';
import { ZonesSection } from './ZonesSection';

let user: { id: string } | null;
let env: { pushSupported: boolean; iosNonStandalone: boolean };
const openInstallGuide = vi.fn();
vi.mock('@/lib/auth/useAuthSession', () => ({ useAuthSession: () => ({ user, email: null, loading: false }) }));
vi.mock('@/lib/pwa/usePushClientEnv', () => ({ usePushClientEnv: () => ({ hydrated: true, iosDismissed: true, ...env }) }));
vi.mock('@/components/providers/PwaOnboardingProvider', () => ({ usePwaOnboarding: () => ({ openInstallGuide }) }));
vi.mock('@/lib/pwa/usePushSubscribe', () => ({
  getPushSubscriptionActive: async () => true,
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
  user = { id: 'user-1' };
  env = { pushSupported: true, iosNonStandalone: false };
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
    user = null;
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
    expect(onPush.mock.calls).toEqual([[true]]);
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

describe('AlertCreateSheet', () => {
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
