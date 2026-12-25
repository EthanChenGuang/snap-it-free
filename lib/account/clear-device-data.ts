import { BROWSE_CENTER_CHANGE_EVENT } from '@/lib/browse-center/storage';
import { FILTER_PREFS_CHANGE_EVENT } from '@/lib/filter-prefs/storage';
import { INBOX_READ_CHANGE_EVENT } from '@/lib/messages/inbox-read-state';
import { ONBOARDING_COMPLETED_STORAGE_KEY } from '@/lib/paywall/gate';
import { clearCachedDraftPhotos } from '@/lib/post-draft/photo-cache';
import { FORGET_STORED_MESSAGE } from '@/lib/pwa/cache-rules';
import { APP_PREFERENCES_KEY } from '@/lib/settings/preferences';

/** Every key the app stores for a person starts like this, so a new one is covered without a change here. */
const PERSONAL_KEY = /^(shoumanwu_|safety_ack_|dm_safety_banner_dismissed)/;
/** Of the device, not of the person: the language, and that the introduction was seen. */
const KEPT_KEYS: readonly string[] = [APP_PREFERENCES_KEY, ONBOARDING_COMPLETED_STORAGE_KEY];

function removeKeys(open: () => Storage, matches: (key: string) => boolean): void {
  try {
    const storage = open();
    for (const key of Object.keys(storage)) if (matches(key)) storage.removeItem(key);
  } catch {
    // Storage blocked: then nothing was stored either.
  }
}

/** After the account is deleted: removes what this browser still holds about the person. */
export async function clearPersonalDataOnDevice(): Promise<void> {
  const isPersonal = (key: string) => PERSONAL_KEY.test(key) && !KEPT_KEYS.includes(key);
  removeKeys(() => localStorage, isPersonal);
  removeKeys(() => sessionStorage, isPersonal);
  clearCachedDraftPhotos();
  for (const type of [BROWSE_CENTER_CHANGE_EVENT, FILTER_PREFS_CHANGE_EVENT, INBOX_READ_CHANGE_EVENT]) {
    window.dispatchEvent(new Event(type));
  }
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    registration?.active?.postMessage({ type: FORGET_STORED_MESSAGE });
  } catch {
    // No worker, so no stored pages.
  }
}
