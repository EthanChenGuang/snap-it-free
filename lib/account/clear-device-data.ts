import { PERSONAL_KEY, clearTabData, removeKeys, tellOtherTabs } from '@/lib/account/clear-tab-data';
import { BROWSE_CENTER_CHANGE_EVENT } from '@/lib/browse-center/storage';
import { FILTER_PREFS_CHANGE_EVENT } from '@/lib/filter-prefs/storage';
import { INBOX_READ_CHANGE_EVENT } from '@/lib/messages/inbox-read-state';
import { ONBOARDING_COMPLETED_STORAGE_KEY } from '@/lib/paywall/gate';
import { FORGET_STORED_MESSAGE } from '@/lib/pwa/cache-rules';
import { APP_PREFERENCES_KEY } from '@/lib/settings/preferences';

/** Of the device, not of the person: the language, and that the introduction was seen. */
const KEPT_KEYS: readonly string[] = [APP_PREFERENCES_KEY, ONBOARDING_COMPLETED_STORAGE_KEY];

/** After the account is deleted: removes what this browser still holds about the person. */
export async function clearPersonalDataOnDevice(): Promise<void> {
  removeKeys(() => localStorage, (key) => PERSONAL_KEY.test(key) && !KEPT_KEYS.includes(key));
  clearTabData();
  tellOtherTabs();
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
