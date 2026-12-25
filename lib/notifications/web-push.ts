import type { SupabaseClient } from '@supabase/supabase-js';
import webpush from 'web-push';

export type MatchNotificationPayload = {
  title: string;
  body: string;
  url: string;
};

export type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** One unresponsive push service must not use up the time of the whole run. */
const PUSH_TIMEOUT_MS = 10_000;

let vapidConfigured = false;

function configureVapid(): boolean {
  if (vapidConfigured) return true;

  const subject = process.env.VAPID_SUBJECT?.trim();
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();

  if (!subject || !publicKey || !privateKey) {
    return false;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export function isVapidConfigured(): boolean {
  return configureVapid();
}

/** D-107/D-108: send match push; delete stale subscription on 410 Gone. */
export async function sendMatchNotification(
  supabase: SupabaseClient,
  row: PushSubscriptionRow,
  payload: MatchNotificationPayload,
): Promise<void> {
  if (!configureVapid()) {
    console.warn('[web-push] VAPID env missing — skipping push send (alert_matches still written)');
    return;
  }

  try {
    await webpush.sendNotification(
      {
        endpoint: row.endpoint,
        keys: { p256dh: row.p256dh, auth: row.auth },
      },
      JSON.stringify(payload),
      { timeout: PUSH_TIMEOUT_MS },
    );
  } catch (error: unknown) {
    const statusCode =
      error && typeof error === 'object' && 'statusCode' in error
        ? (error as { statusCode?: number }).statusCode
        : undefined;

    if (statusCode === 410) {
      const { error: deleteError } = await supabase
        .from('push_subscriptions')
        .delete()
        .eq('id', row.id);

      if (deleteError) {
        console.error('[web-push] Failed to delete stale subscription:', deleteError.message);
      }
      return;
    }

    console.error('[web-push] sendNotification failed:', error);
  }
}

/** Devices per person. Throws when the read fails, so the caller can try again later instead of skipping people. */
export async function loadPushSubscriptions(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Map<string, PushSubscriptionRow[]>> {
  const byUser = new Map<string, PushSubscriptionRow[]>();
  if (userIds.length === 0) return byUser;

  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .in('user_id', userIds);
  if (error) throw new Error(error.message);

  for (const row of (data ?? []) as (PushSubscriptionRow & { user_id: string })[]) {
    byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row]);
  }
  return byUser;
}
