import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLIC_API_PATHS, PUBLIC_PAGES, isSignInCookie, storageRule } from './cache-rules';

const APP_DIR = path.resolve(__dirname, '../../app');
const read = (file: string) => readFileSync(path.join(APP_DIR, file), 'utf8');
const files = readdirSync(APP_DIR, { recursive: true, encoding: 'utf8' }).map((file) => file.split(path.sep).join('/'));
const address = (file: string) => `/${path.posix.dirname(file).replace(/\([^)]*\)\/?/g, '').replace(/^\.$/, '')}`;

/** Every route under app/api with a GET handler, and every page, as its address. */
const getRoutes = files.filter((file) => /^api\/.*route\.ts$/.test(file) && /export\b[^;=(]*\bGET\b/.test(read(file)));
const pages = files.filter((file) => /(^|\/)page\.tsx$/.test(file));

const at = (pathname: string) => storageRule(new URL(pathname, 'https://x.test'), true);
const elsewhere = (href: string) => storageRule(new URL(href), false);
const PERSONAL = /requireAuth|getUser|getSession|Operator|Owner|getListingForDetail|cookies\(|headers\(|authorization|supabase\/(server|service|auth)'|createServiceClient/;

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', ''));
afterEach(() => vi.unstubAllEnvs());

describe('/api/ answers', () => {
  it('stores only the listed public routes', () => {
    expect(getRoutes.length).toBeGreaterThan(20);
    expect(getRoutes.map(address).filter((route) => at(route) !== 'never').sort()).toEqual([...PUBLIC_API_PATHS].sort());
  });

  // A public route answers everyone the same: it must not look at who is asking.
  it.each(PUBLIC_API_PATHS)('%s does not read the visitor\'s sign-in', (route) => {
    expect(at(route)).toBe('public-api');
    expect(read(`${route.slice(1)}/route.ts`)).not.toMatch(PERSONAL);
  });

  it('does not store a route nobody has listed, nor one below or beside a listed one', () => {
    for (const route of ['/api/new', '/api/geo', '/api/geo/reverse/mine', '/api/geo/reversed', '/api/favorites?next=/api/geo/reverse']) {
      expect(at(route)).toBe('never');
    }
    expect(at('/api/geo/reverse?lat=45&lng=12&lang=it')).toBe('public-api');
  });
});

describe('pages', () => {
  it('stores only the listed pages, and listings for signed-out visitors', () => {
    expect(pages.length).toBeGreaterThan(20);
    const rules = Object.fromEntries(pages.map((file) => [address(file), at(address(file).replace('[id]', '550e8400-e29b-41d4-a716-446655440000'))]));
    const stored = Object.entries(rules).filter(([, rule]) => rule !== 'never').map(([page]) => page).sort();
    expect(stored).toEqual([...PUBLIC_PAGES, '/listing/[id]'].sort());
    expect(rules['/listing/[id]']).toBe('if-signed-out');
  });

  it.each(PUBLIC_PAGES)('%s is not filled with personal data by the server', (page) => {
    const file = pages.find((candidate) => address(candidate) === page);
    expect(at(page)).toBe('public-page');
    expect(read(file!)).not.toMatch(PERSONAL);
  });

  // The answer would be another page's, stored under this address and this address's rule.
  it.each(PUBLIC_PAGES)('%s does not send the visitor elsewhere', (page) => {
    expect(read(pages.find((candidate) => address(candidate) === page)!)).not.toMatch(/redirect\(/i);
  });

  it('does not store an address with a sign-in code or token', () => {
    for (const secret of ['code=1', 'token_hash=1&type=email', 'token=1', 'access_token=1', 'refresh_token=1']) {
      for (const page of ['/?onboarding=resume&', '/favorites?', '/listing/550e8400-e29b-41d4-a716-446655440000?', '/api/onboarding/summary?']) {
        expect(at(page + secret), page + secret).toBe('never');
      }
    }
    expect(at('/?onboarding=resume')).toBe('public-page');
  });

  it('knows every listed page that asks who may see listings', () => {
    vi.stubEnv('NEXT_PUBLIC_PAYWALL_ENABLED', 'true');
    for (const page of PUBLIC_PAGES) {
      const asks = /getListingAccess/.test(read(pages.find((candidate) => address(candidate) === page)!));
      expect(at(page), page).toBe(asks ? 'if-signed-out' : 'public-page');
    }
  });

  it('treats the paywall preview of the feed like the paywall', () => {
    expect(at('/?onboarding=1')).toBe('if-signed-out');
    expect(at('/?onboarding=resume')).toBe('public-page');
  });

  it('does not store personal, operator, sign-in or unknown addresses', () => {
    for (const page of ['/post/manage', '/messages/abc', '/admin', '/admin/runs', '/listing/abc/posted', '/listing', '/auth/callback', '/new', '/settings/x']) {
      expect(at(page), page).toBe('never');
    }
  });

  it('leaves the app\'s own files to the default rules', () => {
    for (const file of ['/_next/static/chunks/a.js', '/_next/image?url=x', '/icons/icon-192.png', '/images/a.webp', '/maplibre/maplibre-gl-worker.mjs', '/manifest.webmanifest']) {
      expect(at(file), file).toBe('static');
    }
  });
});

describe('other sites', () => {
  it('never stores a direct answer from Supabase, only public listing photos', () => {
    const project = 'https://abcdefghijklmnopqrst.supabase.co';
    for (const route of ['/rest/v1/listings_public?select=id', '/auth/v1/user', '/storage/v1/object/sign/x/a.jpg', '/storage/v1/object/authenticated/x/a.jpg', '/realtime/v1']) {
      expect(elsewhere(project + route), route).toBe('never');
    }
    expect(elsewhere(`${project}/storage/v1/object/public/ugc-photos/a/b.jpg`)).toBe('public-file');
  });

  it('stores photos, map and fonts, and nothing else', () => {
    for (const href of ['https://images.sbito.it/api/v1/x?rule=card-mobile-new-large-1x-auto', 'https://images1.vinted.net/t/a.webp', 'https://scontent.xx.fbcdn.net/a.jpg', 'https://tiles.openfreemap.org/styles/liberty']) {
      expect(elsewhere(href), href).toBe('public-file');
    }
    expect(elsewhere('https://fonts.googleapis.com/css2?family=Inter')).toBe('static');
    expect(elsewhere('https://fonts.gstatic.com/s/a.woff2')).toBe('static');
    for (const href of ['https://example.com/a.jpg', 'https://evil-sbito.it/a.jpg', 'https://images.sbito.it.example.com/a.jpg', 'https://lh3.googleusercontent.com/a']) {
      expect(elsewhere(href), href).toBe('never');
    }
  });
});

it('recognises the sign-in cookie, whole or in parts, but not the one of an unfinished sign-in', () => {
  expect(['sb-abc-auth-token', 'sb-abc-auth-token.0', 'sb-abc-auth-token.12'].every(isSignInCookie)).toBe(true);
  expect(['sb-abc-auth-token-code-verifier', 'theme', 'xsb-abc-auth-token'].some(isSignInCookie)).toBe(false);
});
