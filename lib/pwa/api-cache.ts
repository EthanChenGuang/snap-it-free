/**
 * Which GET answers of /api/ the service worker (app/sw.ts) may keep on the device. Everything not listed here is
 * never stored and never replayed: it can belong to the signed-in person, and the next one on a shared device would see it.
 * List a route only when it answers everyone the same.
 */
export const CACHEABLE_API_PATHS: readonly string[] = ['/api/geo/reverse', '/api/onboarding/summary'];

type Target = { url: URL; sameOrigin: boolean };

export function isApiRequest({ url, sameOrigin }: Target): boolean {
  return sameOrigin && url.pathname.startsWith('/api/');
}

export function isCacheableApiRequest(target: Target): boolean {
  return isApiRequest(target) && CACHEABLE_API_PATHS.includes(target.url.pathname);
}
