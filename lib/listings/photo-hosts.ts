/** Image hosts of the marketplaces we scrape, subdomains included (see scraper/fixtures and next.config.ts). */
const MARKETPLACE_IMAGE_HOSTS = ['sbito.it', 'subito.it', 'vinted.net', 'cdn.wallapop.com', 'fbcdn.net'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const PHOTO_PATH = /^\/storage\/v1\/object\/public\/ugc-photos\/([\w-]+)\/[\w-][\w.-]*$/;

function parseUrl(value: string | undefined): URL | null {
  try {
    return new URL(value ?? '');
  } catch {
    return null;
  }
}

/** The folder (user id) of a photo in our public ugc-photos bucket, or null for any other address. */
function userPhotoFolder(value: string): string | null {
  const storage = parseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim());
  const url = parseUrl(value);
  if (!storage || !url || url.origin !== storage.origin) return null;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname))) return null;
  // Only the plain form that uploads return: no user info, query, fragment, dot segments or escapes.
  if (value !== `${url.origin}${url.pathname}`) return null;
  return url.pathname.match(PHOTO_PATH)?.[1] ?? null;
}

/** True for a photo that this user uploaded through /api/ugc/upload. */
export function isUserPhotoUrl(value: string, userId: string): boolean {
  return userPhotoFolder(value) === userId;
}

/** True for an address our server may download a listing photo from. */
export function isKnownPhotoUrl(value: string): boolean {
  if (userPhotoFolder(value)) return true;
  const url = parseUrl(value);
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return MARKETPLACE_IMAGE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}
