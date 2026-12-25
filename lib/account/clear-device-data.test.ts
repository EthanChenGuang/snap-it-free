import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readBrowseCenter, writeBrowseCenter, BROWSE_CENTER_CHANGE_EVENT } from '@/lib/browse-center/storage';
import { DEFAULT_FILTER_PREFS, readFilterPrefs, writeFilterPrefs } from '@/lib/filter-prefs/storage';
import { getCachedDraftPhotos, setCachedDraftPhotos } from '@/lib/post-draft/photo-cache';
import { FORGET_STORED_MESSAGE } from '@/lib/pwa/cache-rules';
import { removeRetiredKeys } from '@/lib/settings/retired-keys';
import { clearPersonalDataOnDevice } from './clear-device-data';
import { clearWhenDeletedInAnotherTab } from './clear-tab-data';

const postMessage = vi.fn();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  postMessage.mockReset();
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ active: { postMessage } }) } });
});
afterEach(() => vi.unstubAllGlobals());

it('removes what belongs to the person and keeps settings of the device and data of others', async () => {
  for (const key of [
    'shoumanwu_inbox_read_at', 'shoumanwu_onboarding_resume_v3', 'shoumanwu_reported_listings', 'shoumanwu_marketing_optin',
    'shoumanwu_favorites', 'shoumanwu_some_future_key', 'safety_ack_abc',
  ]) localStorage.setItem(key, 'x');
  const kept = {
    shoumanwu_app_preferences: '{"language":"it"}', shoumanwu_onboarding_completed_v2: '1', zerodollar_onboarding_count_off: '1',
    'sb-x-auth-token': 'x', 'snap-it-free-admin-auto-translate-all': 'x',
  };
  for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
  for (const key of ['shoumanwu_post_draft', 'shoumanwu_pending_checkout_v1', 'dm_safety_banner_dismissed_abc']) sessionStorage.setItem(key, 'x');

  await clearPersonalDataOnDevice();
  expect({ ...localStorage }).toEqual(kept);
  expect({ ...sessionStorage }).toEqual({});
});

it('also resets what the open page holds in memory', async () => {
  writeBrowseCenter({ lat: 45.4387654, lng: 12.3354321, label: 'Casa' });
  writeFilterPrefs({ ...DEFAULT_FILTER_PREFS, city: 'venice' });
  setCachedDraftPhotos([new File(['x'], 'x.jpg')]);
  const changed = vi.fn();
  window.addEventListener(BROWSE_CENTER_CHANGE_EVENT, changed);
  await clearPersonalDataOnDevice();
  window.removeEventListener(BROWSE_CENTER_CHANGE_EVENT, changed);
  expect(changed).toHaveBeenCalled();
  expect(readBrowseCenter()).toBeNull();
  expect(readFilterPrefs()).toEqual(DEFAULT_FILTER_PREFS);
  expect(getCachedDraftPhotos()).toEqual([]);
});

it('asks the service worker to forget stored pages, and goes on without one', async () => {
  await clearPersonalDataOnDevice();
  expect(postMessage).toHaveBeenCalledWith({ type: FORGET_STORED_MESSAGE });
  vi.stubGlobal('navigator', {});
  await expect(clearPersonalDataOnDevice()).resolves.toBeUndefined();
});

it('goes on when the browser blocks its storage', async () => {
  vi.stubGlobal('localStorage', undefined);
  await expect(clearPersonalDataOnDevice()).resolves.toBeUndefined();
  expect(() => removeRetiredKeys()).not.toThrow();
});

it('removes the stored answer of the retired marketing box and nothing else', () => {
  localStorage.setItem('shoumanwu_marketing_optin', '1');
  localStorage.setItem('shoumanwu_favorites', '[]');
  removeRetiredKeys();
  expect({ ...localStorage }).toEqual({ shoumanwu_favorites: '[]' });
});

it('a second tab drops its own draft too, and only then', async () => {
  const stop = clearWhenDeletedInAnotherTab();
  const drafts = () => {
    sessionStorage.setItem('shoumanwu_post_draft', 'x');
    setCachedDraftPhotos([new File(['x'], 'x.jpg')]);
  };
  // What the browser tells the other tabs about each change of this one.
  const written: StorageEvent[] = [];
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, newValue) {
    if (this === localStorage) written.push(new StorageEvent('storage', { key, newValue }));
  });
  await clearPersonalDataOnDevice();
  setItem.mockRestore();

  drafts();
  window.dispatchEvent(new StorageEvent('storage', { key: 'shoumanwu_favorites', newValue: '[]' }));
  expect(sessionStorage.getItem('shoumanwu_post_draft')).toBe('x');
  for (const event of written) window.dispatchEvent(event);
  expect(sessionStorage.getItem('shoumanwu_post_draft')).toBeNull();
  expect(getCachedDraftPhotos()).toEqual([]);

  stop();
  drafts();
  for (const event of written) window.dispatchEvent(event);
  expect(sessionStorage.getItem('shoumanwu_post_draft')).toBe('x');
});
