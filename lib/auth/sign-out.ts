import type { SignOut } from '@supabase/supabase-js';
import { unsubscribePush } from '@/lib/pwa/usePushSubscribe';
import { createClient } from '@/lib/supabase/client';

const DEVICE_REMOVAL_LIMIT_MS = 3000;

/**
 * The only way to sign out. Removes this browser's push device first, because that needs the session: on a shared
 * browser the next person must not see pushes for this one. A failed or slow removal does not stop the sign-out.
 */
export async function signOut(options?: SignOut) {
  await Promise.race([
    unsubscribePush().catch(() => false),
    new Promise((resolve) => setTimeout(resolve, DEVICE_REMOVAL_LIMIT_MS)),
  ]);
  return createClient().auth.signOut(options);
}
