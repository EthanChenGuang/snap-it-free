import { createClient } from '@/lib/supabase/client';
import { canOfferPush, canRequestPushPermission, isIOS, isStandalonePwa } from '@/lib/pwa/ios-detect';
import { urlBase64ToUint8Array } from '@/lib/pwa/vapid';
import { readAppPreferences } from '@/lib/settings/preferences';

const WORKER_LIMIT_MS = 10_000;

export type PushSubscribeResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'not_logged_in'
        | 'ios_not_ready'
        | 'unsupported'
        | 'vapid_missing'
        | 'permission_denied'
        | 'subscribe_error';
    };

/** D-110: gates permission + subscribe; call only from a user click handler. */
export async function requestPushPermissionAndSubscribe(): Promise<PushSubscribeResult> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, reason: 'not_logged_in' };
  }

  // Every iOS browser (Safari, Edge, Chrome…) lacks web push in a normal tab; it only exists once the app is
  // opened from the Home Screen. Check this before feature detection, or iPhone users get "unsupported"
  // instead of the Add to Home Screen guidance.
  if (isIOS() && !isStandalonePwa()) {
    return { ok: false, reason: 'ios_not_ready' };
  }

  if (!canOfferPush()) {
    return { ok: false, reason: 'unsupported' };
  }

  if (!canRequestPushPermission(true)) {
    return { ok: false, reason: 'ios_not_ready' };
  }

  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  if (!vapidPublicKey) {
    return { ok: false, reason: 'vapid_missing' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, reason: 'permission_denied' };
  }

  try {
    const registration = await workerReady();
    const before = await checkDevice();
    if (before.owner === 'unknown') return { ok: false, reason: 'subscribe_error' };
    // A fresh address after somebody else, so that two people never share one.
    if (before.owner === 'other') await before.device?.unsubscribe();

    const subscribe = () =>
      registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    const subscription = await subscribe().catch(async (error: unknown) => {
      if (before.owner !== 'own') throw error;
      // Made with an earlier key of the server: it gets no pushes any more.
      await before.device?.unsubscribe();
      return subscribe();
    });

    const { language } = readAppPreferences();
    const subscriptionJson = subscription.toJSON();
    const saved = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...subscriptionJson, locale: language }),
    }).then(
      (response) => response.ok,
      () => false,
    );

    if (!saved) {
      // Their own device was saved before and still works.
      if (subscription.endpoint !== before.device?.endpoint) await subscription.unsubscribe();
      return { ok: false, reason: 'subscribe_error' };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'subscribe_error' };
  }
}

/** `serviceWorker.ready` never settles when the worker does not start. */
function workerReady(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('service worker not ready')), WORKER_LIMIT_MS)),
  ]);
}

/** Answers null when there is no worker. */
async function currentDevice(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function unsubscribePush(): Promise<boolean> {
  try {
    const device = await currentDevice();
    if (!device) return true;
    // Each half is enough to stop the pushes, so neither waits for the other.
    const [removed] = await Promise.allSettled([
      device.unsubscribe(),
      fetch('/api/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: device.endpoint }),
        keepalive: true,
      }),
    ]);
    return removed.status === 'fulfilled';
  } catch {
    return false;
  }
}

type DeviceOwner = 'none' | 'own' | 'other' | 'unknown';

/** Whether the device in this browser is stored for the signed-in person. */
async function checkDevice(): Promise<{ device: PushSubscription | null; owner: DeviceOwner }> {
  const device = await currentDevice();
  if (!device) return { device, owner: 'none' };
  const response = await fetch('/api/push/subscribe').catch(() => null);
  if (!response?.ok) return { device, owner: 'unknown' };
  const { endpoints } = (await response.json()) as { endpoints: string[] };
  return { device, owner: endpoints.includes(device.endpoint) ? 'own' : 'other' };
}

/**
 * After signing in: a push device left in this browser by somebody else is dropped. Its address stops working, so
 * the pushes of that person end here, and the alert job removes the stored row at the next answer 404 or 410.
 */
export async function releaseOtherPersonsDevice(): Promise<DeviceOwner> {
  try {
    const { device, owner } = await checkDevice();
    if (owner !== 'other') return owner;
    // Removing works on the whole browser: leave a device that was turned on while the question was out.
    const now = await currentDevice();
    if (now?.endpoint === device?.endpoint) await now?.unsubscribe();
    return owner;
  } catch {
    // Leave the device alone.
    return 'unknown';
  }
}

/** Whether push is on in this browser for the signed-in person; null when that cannot be checked. */
export async function getPushSubscriptionActive(): Promise<boolean | null> {
  if (!canOfferPush()) return false;
  if ((await releaseOtherPersonsDevice()) === 'unknown') return null;
  return Boolean(await currentDevice().catch(() => null));
}
