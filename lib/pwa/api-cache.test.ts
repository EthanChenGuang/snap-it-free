import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CACHEABLE_API_PATHS, isApiRequest, isCacheableApiRequest } from './api-cache';

const API_DIR = path.resolve(__dirname, '../../app/api');
const read = (file: string) => readFileSync(path.join(API_DIR, file), 'utf8');
/** Every route under app/api with a GET handler, as its address. */
const getRoutes = readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
  .filter((file) => path.basename(file) === 'route.ts' && /export\b[^;=(]*\bGET\b/.test(read(file)))
  .map((file) => `/api/${path.dirname(file).split(path.sep).join('/')}`);

const at = (pathname: string, sameOrigin = true) => ({ url: new URL(pathname, 'https://x.test'), sameOrigin });

describe('which /api/ answers the service worker may store', () => {
  it('stores only the listed public routes', () => {
    expect(getRoutes.length).toBeGreaterThan(20);
    expect(getRoutes.filter((route) => isCacheableApiRequest(at(route)))).toEqual([...CACHEABLE_API_PATHS].sort());
  });

  // A public route answers everyone the same: it must not look at who is asking.
  it.each(CACHEABLE_API_PATHS)('%s does not read the visitor\'s sign-in', (route) => {
    expect(read(`${route.slice('/api/'.length)}/route.ts`)).not.toMatch(
      /requireAuth|Operator|Session|cookies\(|headers\(|authorization|supabase\/(server|service|auth)'|createServiceClient/i,
    );
  });

  it('does not store a route nobody has listed, nor one below or beside a listed one', () => {
    for (const pathname of ['/api/something-new', '/api/geo', '/api/geo/reverse/mine', '/api/geo/reversed', '/api/user/marketing-consent']) {
      expect(isApiRequest(at(pathname))).toBe(true);
      expect(isCacheableApiRequest(at(pathname))).toBe(false);
    }
  });

  it('ignores the query', () => {
    expect(isCacheableApiRequest(at('/api/geo/reverse?lat=45&lng=12&lang=it'))).toBe(true);
    expect(isCacheableApiRequest(at('/api/favorites?next=/api/geo/reverse'))).toBe(false);
  });

  it('is about our own /api/ addresses only', () => {
    expect(isApiRequest(at('/apidocs'))).toBe(false);
    expect(isApiRequest(at('/api/geo/reverse', false))).toBe(false);
    expect(isCacheableApiRequest(at('/api/geo/reverse', false))).toBe(false);
  });
});
