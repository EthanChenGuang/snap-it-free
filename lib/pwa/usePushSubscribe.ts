import { createClient } from '@/lib/supabase/client';
import { canOfferPush, canRequestPushPermission, isIOS, isStandalonePwa } from '@/lib/pwa/ios-detect';
import { urlBase64ToUint8Array } from '@/lib/pwa/vapid';
import { readAppPreferences } from '@/lib/settings/preferences';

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
    const registration = await navigator.serviceWorker.ready;
    // Whoever turned push on here before: a fresh address, so that two people never share one.
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });

    const { language } = readAppPreferences();
    const subscriptionJson = subscription.toJSON();
    const response = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...subscriptionJson, locale: language }),
    });

    if (!response.ok) {
      await subscription.unsubscribe();
      return { ok: false, reason: 'subscribe_error' };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'subscribe_error' };
  }
}

/** `serviceWorker.ready` never settles without a worker; this answers null instead. */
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

/**
 * After signing in: a push device left in this browser by somebody else is dropped. Its address stops working, so
 * the pushes of that person end here, and the alert job removes the stored row at the next answer 404 or 410.
 */
export async function releaseOtherPersonsDevice(): Promise<void> {
  try {
    const device = await currentDevice();
    if (!device) return;
    const response = await fetch('/api/push/subscribe');
    if (!response.ok) return;
    const { endpoints } = (await response.json()) as { endpoints: string[] };
    if (!endpoints.includes(device.endpoint)) await device.unsubscribe();
  } catch {
    // Unknown owner: leave the device alone.
  }
}

export async function getPushSubscriptionActive(): Promise<boolean> {
  if (!canOfferPush()) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return Boolean(subscription);
  } catch {
    return false;
  }
}
