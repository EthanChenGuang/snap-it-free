import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isKnownPhotoUrl, isUserPhotoUrl } from './photo-hosts';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FOLDER = 'https://project.supabase.co/storage/v1/object/public/ugc-photos';
const PHOTO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';

beforeEach(() => vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.co'));
afterEach(() => vi.unstubAllEnvs());

describe('isUserPhotoUrl', () => {
  it('accepts a photo in the own folder', () => {
    expect(isUserPhotoUrl(`${FOLDER}/${USER}/${PHOTO}`, USER)).toBe(true);
  });

  it.each([
    ['another host', `https://example.org/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['a host that only starts the same', `https://project.supabase.co.example.org/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['the path inside a query', `https://example.org/?x=${FOLDER}/${USER}/${PHOTO}`],
    ['user info before another host', `https://project.supabase.co@example.org/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['user info before the right host', `https://me:pw@project.supabase.co/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['another port', `https://project.supabase.co:8443/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['http', `http://project.supabase.co/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['another scheme', `ftp://project.supabase.co/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`],
    ['another bucket', `https://project.supabase.co/storage/v1/object/public/other/${USER}/${PHOTO}`],
    ['another API', `https://project.supabase.co/rest/v1/ugc-photos/${USER}/${PHOTO}`],
    ['the folder of another user', `${FOLDER}/${OTHER}/${PHOTO}`],
    ['dot segments out of the folder', `${FOLDER}/${USER}/../${OTHER}/${PHOTO}`],
    ['dot segments into the folder', `${FOLDER}/${OTHER}/../${USER}/${PHOTO}`],
    ['encoded dot segments', `${FOLDER}/${USER}/%2e%2e/${OTHER}/${PHOTO}`],
    ['an encoded slash', `${FOLDER}/${USER}/..%2F${OTHER}%2F${PHOTO}`],
    ['an encoded file name', `${FOLDER}/${USER}/%63.jpg`],
    ['a backslash', `${FOLDER}/${USER}\\${PHOTO}`],
    ['a subfolder', `${FOLDER}/${USER}/x/${PHOTO}`],
    ['no file name', `${FOLDER}/${USER}/`],
    ['a query', `${FOLDER}/${USER}/${PHOTO}?download=1`],
    ['an empty query', `${FOLDER}/${USER}/${PHOTO}?`],
    ['a fragment', `${FOLDER}/${USER}/${PHOTO}#x`],
    ['space around it', ` ${FOLDER}/${USER}/${PHOTO} `],
    ['no URL', 'photo.jpg'],
  ])('refuses %s', (_, url) => {
    expect(isUserPhotoUrl(url, USER)).toBe(false);
  });

  it('allows http for a local development host only', () => {
    const at = (origin: string) => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
      return isUserPhotoUrl(`${origin}/storage/v1/object/public/ugc-photos/${USER}/${PHOTO}`, USER);
    };
    expect(at('http://127.0.0.1:54321')).toBe(true);
    expect(at('http://localhost:54321')).toBe(true);
    expect(at('http://project.supabase.co')).toBe(false);
  });

  it.each([undefined, '', 'not a url'])('refuses everything when the storage host is %j', (origin) => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
    expect(isUserPhotoUrl(`${FOLDER}/${USER}/${PHOTO}`, USER)).toBe(false);
  });
});

describe('isKnownPhotoUrl', () => {
  it.each([
    'https://images.sbito.it/api/v1/sbt-ads-images-pro/images/12/x?rule=card-mobile-new-small-2x-auto',
    'https://images.subito.it/x.jpg',
    'https://images1.vinted.net/t/01_02382_x/f800/1.jpeg?s=a',
    'https://cdn.wallapop.com/images/84/00/x-medium.webp',
    'https://scontent.xx.fbcdn.net/v/t39.30808-6/x.jpg?oh=1&oe=2',
    `${FOLDER}/${USER}/${PHOTO}`,
  ])('accepts %s', (url) => {
    expect(isKnownPhotoUrl(url)).toBe(true);
  });

  it.each([
    'https://example.org/x.jpg',
    'https://sbito.it.example.org/x.jpg',
    'https://notsbito.it/x.jpg',
    'https://example.org/images.sbito.it/x.jpg',
    'https://images.sbito.it@example.org/x.jpg',
    'https://me@images.sbito.it/x.jpg',
    'https://images.sbito.it:8443/x.jpg',
    'http://images.sbito.it/x.jpg',
    'http://127.0.0.1/x.jpg',
    'http://169.254.169.254/latest',
    'https://project.supabase.co/rest/v1/listings',
    'not a url',
  ])('refuses %s', (url) => {
    expect(isKnownPhotoUrl(url)).toBe(false);
  });
});
