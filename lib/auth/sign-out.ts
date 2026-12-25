import { isAuthRetryableFetchError, type SignOut } from '@supabase/supabase-js';
import { unsubscribePush } from '@/lib/pwa/usePushSubscribe';
import { createClient } from '@/lib/supabase/client';

const DEVICE_REMOVAL_LIMIT_MS = 3000;
/** Renewing an expired session without a connection goes on for about half a minute. */
const SESSION_LIMIT_MS = 5000;

const after = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/**
 * The only way to sign out; false when the person is still signed in. Removes this browser's push device first,
 * because that needs the session: on a shared browser the next person must not see pushes for this one. A failed or
 * slow removal does not stop the sign-out.
 */
export async function signOut(options?: SignOut): Promise<boolean> {
  const { auth } = createClient();
  const current = await Promise.race([auth.getSession(), after(SESSION_LIMIT_MS, null)]);
  // Offline with an expired session: signing out cannot work now, so push stays as it is.
  if (!current || (current.error && isAuthRetryableFetchError(current.error))) return false;

  if (current.data.session) {
    await Promise.race([unsubscribePush().catch(() => false), after(DEVICE_REMOVAL_LIMIT_MS, false)]);
  }

  const { error: signOutError } = await auth.signOut(options);
  return !signOutError || (await auth.getSession()).data.session === null;
}
