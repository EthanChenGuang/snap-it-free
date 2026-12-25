import { clearCachedDraftPhotos } from '@/lib/post-draft/photo-cache';

/** Every key the app stores for a person starts like this, so a new one is covered without a change here. */
export const PERSONAL_KEY = /^(shoumanwu_|safety_ack_|dm_safety_banner_dismissed)/;
/** Written and removed at once: the browser reports the change to the other tabs of the app. */
const DELETED_SIGNAL_KEY = 'shoumanwu_account_deleted';

export function removeKeys(open: () => Storage, matches: (key: string) => boolean): void {
  try {
    const storage = open();
    for (const key of Object.keys(storage)) if (matches(key)) storage.removeItem(key);
  } catch {
    // Storage blocked: then nothing was stored either.
  }
}

/** `sessionStorage` and the photos of a draft belong to one tab; no other tab can clear them. */
export function clearTabData(): void {
  removeKeys(() => sessionStorage, (key) => PERSONAL_KEY.test(key));
  clearCachedDraftPhotos();
}

export function tellOtherTabs(): void {
  try {
    localStorage.setItem(DELETED_SIGNAL_KEY, '1');
    localStorage.removeItem(DELETED_SIGNAL_KEY);
  } catch {
    // Storage blocked: then nothing was stored in the other tabs either.
  }
}

/** Returns a function that stops listening. */
export function clearWhenDeletedInAnotherTab(): () => void {
  const onStorage = ({ key, newValue }: StorageEvent) => {
    if (key === DELETED_SIGNAL_KEY && newValue !== null) clearTabData();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}
