import { isPaywallFlagEnabled } from '@/lib/paywall/gate';

/**
 * What the service worker (app/sw.ts) may keep on the device. Everything not named here is never stored and never
 * replayed: it can belong to the signed-in person, and the next one on a shared device would see it.
 * List an address only when it answers everyone the same.
 */
export type StorageRule =
  | 'public-api'
  | 'public-page'
  /** A page that can hold personal data, but not for a visitor who is signed out. */
  | 'if-signed-out'
  /** Photos and map data of other sites. */
  | 'public-file'
  /** The app's own files: left to the default rules. */
  | 'static'
  | 'never';

/** Sent by the app to the worker when an account is deleted: forget stored pages, place names, photos and maps. */
export const FORGET_STORED_MESSAGE = 'forget-stored';

export const PUBLIC_API_PATHS: readonly string[] = ['/api/geo/reverse', '/api/onboarding/summary'];

/**
 * The server sends these the same to everyone; personal parts are loaded by the browser through /api/.
 * No page that redirects: another page's answer would be stored under its address and its rule.
 */
export const PUBLIC_PAGES: readonly string[] = [
  '/', '/favorites', '/messages', '/post', '/privacy', '/select-location', '/settings', '/terms',
];
/** With the paywall on, these depend on the visitor's subscription. */
const PAYWALLED_PAGES: readonly string[] = ['/', '/favorites'];
/** Shows the owner fields that nobody else gets. */
const LISTING_PAGE = /^\/listing\/[0-9a-f-]{36}$/i;

/** In the address after signing in. The whole address is the key of a stored copy. */
const SIGN_IN_SECRETS: readonly string[] = ['code', 'token', 'token_hash', 'access_token', 'refresh_token'];

const STATIC_PATHS = /^\/(_next|icons|images|maplibre)\/|^\/manifest\.webmanifest$/;
const PUBLIC_FILE_HOSTS = /(^|\.)(sbito\.it|subito\.it|vinted\.net|wallapop\.com|tiles\.openfreemap\.org|fbcdn\.net)$/;

export function storageRule(url: URL, sameOrigin: boolean): StorageRule {
  const { hostname, pathname, searchParams } = url;
  if (!sameOrigin) {
    const isPublicPhoto = hostname.endsWith('.supabase.co') && pathname.startsWith('/storage/v1/object/public/');
    return isPublicPhoto || PUBLIC_FILE_HOSTS.test(hostname) ? 'public-file' : 'never';
  }
  if (SIGN_IN_SECRETS.some((name) => searchParams.has(name))) return 'never';
  if (pathname.startsWith('/api/')) return PUBLIC_API_PATHS.includes(pathname) ? 'public-api' : 'never';
  if (STATIC_PATHS.test(pathname)) return 'static';
  if (LISTING_PAGE.test(pathname)) return 'if-signed-out';
  if (!PUBLIC_PAGES.includes(pathname)) return 'never';
  const paywalled = isPaywallFlagEnabled() || searchParams.get('onboarding') === '1';
  return paywalled && PAYWALLED_PAGES.includes(pathname) ? 'if-signed-out' : 'public-page';
}

/** Supabase keeps the session in this cookie, split in numbered parts when it is long. */
export function isSignInCookie(name: string): boolean {
  return /^sb-.+-auth-token(\.\d+)?$/.test(name);
}
