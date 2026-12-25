import { isAuthRetryableFetchError, type SignOut } from '@supabase/supabase-js';
import { unsubscribePush } from '@/lib/pwa/usePushSubscribe';
import { createClient } from '@/lib/supabase/client';

const DEVICE_REMOVAL_LIMIT_MS = 3000;

/**
 * The only way to sign out; false when the person is still signed in. Removes this browser's push device first,
 * because that needs the session: on a shared browser the next person must not see pushes for this one. A failed or
 * slow removal does not stop the sign-out.
 */
export async function signOut(options?: SignOut): Promise<boolean> {
  const { auth } = createClient();
  const { data, error } = await auth.getSession();
  // Offline with an expired session: signing out cannot work now, so push stays as it is.
  if (error && isAuthRetryableFetchError(error)) return false;

  if (data.session) {
    await Promise.race([
      unsubscribePush().catch(() => false),
      new Promise((resolve) => setTimeout(resolve, DEVICE_REMOVAL_LIMIT_MS)),
    ]);
  }

  const { error: signOutError } = await auth.signOut(options);
  return !signOutError || (await auth.getSession()).data.session === null;
}
