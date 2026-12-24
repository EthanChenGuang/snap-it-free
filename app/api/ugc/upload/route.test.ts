// @vitest-environment node
import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_UPLOAD_BYTES } from '@/lib/ugc/schemas';

const { requireAuth, upload, stripExifSpy } = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  upload: vi.fn(),
  stripExifSpy: vi.fn(),
}));

vi.mock('@/lib/supabase/auth', () => ({ requireAuth }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    storage: {
      from: () => ({
        upload,
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.test/${path}` } }),
      }),
    },
  }),
}));
// Real conversion, wrapped so tests can assert which files reach the image decoder.
vi.mock('@/lib/ugc/exif-strip', async (importOriginal) => {
  const { stripExif } = await importOriginal<typeof import('@/lib/ugc/exif-strip')>();
  return { stripExif: stripExifSpy.mockImplementation(stripExif) };
});

import { POST } from './route';

type Format = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'tiff';
const photos = {} as Record<Format, Buffer>;
const warn = vi.spyOn(console, 'warn');

beforeAll(async () => {
  const image = sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: '#c84010',
      noise: { type: 'gaussian', mean: 128, sigma: 40 },
    },
  }).withExif({ IFD0: { Make: 'TestCamera' } });
  for (const format of ['jpeg', 'png', 'webp', 'avif', 'gif', 'tiff'] as const) {
    photos[format] = await image.clone().toFormat(format).toBuffer();
  }
});

beforeEach(() => {
  requireAuth.mockReset().mockResolvedValue({ id: 'user-1' });
  upload.mockReset().mockResolvedValue({ error: null });
  stripExifSpy.mockClear();
  warn.mockReset().mockImplementation(() => {});
});

async function post(bytes: Buffer, type: string) {
  const form = new FormData();
  form.append('photo', new File([new Uint8Array(bytes)], 'photo', { type }));
  const res = await POST(new Request('https://app.test/api/ugc/upload', { method: 'POST', body: form }));
  return { status: res.status, body: await res.json() };
}

describe('POST /api/ugc/upload', () => {
  it.each(['jpeg', 'png', 'webp'] as const)('stores a %s photo as a JPEG without EXIF', async (format) => {
    const res = await post(photos[format], `image/${format}`);

    expect(res.status).toBe(200);
    expect(res.body.photoUrl).toMatch(/^https:\/\/storage\.test\/user-1\/.+\.jpg$/);
    const stored = await sharp(upload.mock.calls[0][1]).metadata();
    expect(stored).toMatchObject({ format: 'jpeg', width: 64, height: 48 });
    expect(stored.exif).toBeUndefined();
  });

  it('accepts an allowed format declared as another allowed format', async () => {
    expect((await post(photos.png, 'image/jpeg')).status).toBe(200);
  });

  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
  const otherRiff = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1');
  it.each([
    ['AVIF', () => photos.avif],
    ['GIF', () => photos.gif],
    ['TIFF', () => photos.tiff],
    ['SVG', () => svg],
    ['non-WebP RIFF', () => otherRiff],
    ['plain text', () => Buffer.from('not an image')],
    ['two-byte', () => photos.jpeg.subarray(0, 2)],
    ['empty', () => Buffer.alloc(0)],
  ])('rejects %s content under an allowed type before decoding', async (_name, content) => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      expect(await post(content(), type)).toEqual({ status: 400, body: { error: 'Invalid file type' } });
    }
    expect(stripExifSpy).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['jpeg', 'png', 'webp'] as const)('rejects a truncated %s', async (format) => {
    const half = photos[format].subarray(0, photos[format].length >> 1);
    expect(await post(half, `image/${format}`)).toEqual({ status: 400, body: { error: 'Invalid image' } });
    expect(upload).not.toHaveBeenCalled();
  });

  it('still rejects a declared type outside the allowed list', async () => {
    const res = await post(photos.jpeg, 'image/heic');
    expect(res).toEqual({ status: 400, body: { error: 'Invalid file type' } });
  });

  it('still rejects a file over the size limit', async () => {
    const res = await post(Buffer.concat([photos.jpeg, Buffer.alloc(MAX_UPLOAD_BYTES)]), 'image/jpeg');
    expect(res).toEqual({ status: 400, body: { error: 'File too large' } });
  });

  it('requires a signed-in user', async () => {
    requireAuth.mockResolvedValue(null);
    expect((await post(photos.jpeg, 'image/jpeg')).status).toBe(401);
  });

  it('refuses a body that is not a form', async () => {
    const res = await POST(new Request('https://app.test/api/ugc/upload', { method: 'POST', body: 'x' }));
    expect(res.status).toBe(400);
    expect(warn).toHaveBeenCalledWith('[ugc/upload] rejected', '{"status":400,"reason":"malformed form"}');
  });

  it('logs the reason, type and size of a rejection and nothing personal', async () => {
    await post(photos.jpeg, 'image/heic');
    await post(photos.gif, 'image/jpeg');
    await post(photos.jpeg.subarray(0, photos.jpeg.length >> 1), 'image/jpeg');
    await post(Buffer.alloc(MAX_UPLOAD_BYTES + 1), 'image/jpeg');
    upload.mockResolvedValue({ error: { message: 'bucket down for user-1/x.jpg', statusCode: '503' } });
    await post(photos.jpeg, 'image/jpeg');
    requireAuth.mockResolvedValue(null);
    await post(photos.jpeg, 'image/jpeg');

    const size = photos.jpeg.length;
    expect(warn.mock.calls.map(([, detail]) => JSON.parse(detail))).toEqual([
      { status: 400, reason: 'type not accepted', type: 'image/heic', size },
      { status: 400, reason: 'content not accepted', type: 'image/jpeg', size: photos.gif.length },
      { status: 400, reason: 'cannot decode', type: 'image/jpeg', size: size >> 1 },
      { status: 400, reason: 'too large', type: 'image/jpeg', size: MAX_UPLOAD_BYTES + 1 },
      { status: 500, reason: 'storage 503', type: 'image/jpeg', size },
      { status: 401, reason: 'signed out' },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('user-1');
  });

  it('logs nothing for an accepted photo', async () => {
    await post(photos.jpeg, 'image/jpeg');
    expect(warn).not.toHaveBeenCalled();
  });
});
