import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preparePhotoForUpload } from './prepare-upload';
import { MAX_UPLOAD_BYTES } from './schemas';

/** Vercel refuses a larger request before our route runs (FUNCTION_PAYLOAD_TOO_LARGE). */
const VERCEL_BODY_LIMIT = 4_500_000;

const SIGNATURES = {
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  webp: [...Buffer.from('RIFF\0\0\0\0WEBP', 'latin1')],
  heic: [...Buffer.from('\0\0\0\x18ftypheic', 'latin1')],
};

function photo(content: keyof typeof SIGNATURES, type: string, size = 1_000_000): File {
  const bytes = new Uint8Array(size);
  bytes.set(SIGNATURES[content]);
  return new File([bytes], 'photo', { type });
}

let decodable: { width: number; height: number } | null;
let encodedSize: (width: number, quality: number) => number;
let encodes: { width: number; height: number; type: string; quality: number }[];

beforeEach(() => {
  decodable = { width: 4032, height: 3024 };
  encodedSize = () => 2_000_000;
  encodes = [];

  vi.stubGlobal(
    'Image',
    class {
      onload?: () => void;
      onerror?: () => void;
      naturalWidth = decodable?.width ?? 0;
      naturalHeight = decodable?.height ?? 0;
      set src(_url: string) {
        queueMicrotask(() => (decodable ? this.onload?.() : this.onerror?.()));
      }
    },
  );
  // jsdom has no Blob.arrayBuffer.
  Blob.prototype.arrayBuffer ??= function (this: Blob) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(this);
    });
  };
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage: vi.fn(),
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    type,
    quality,
  ) {
    encodes.push({ width: this.width, height: this.height, type: type!, quality: quality! });
    done(new Blob([new Uint8Array(encodedSize(this.width, quality!))], { type }));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('preparePhotoForUpload', () => {
  it('leaves room for the multipart envelope under the Vercel limit', () => {
    expect(MAX_UPLOAD_BYTES).toBeLessThanOrEqual(VERCEL_BODY_LIMIT - 100_000);
  });

  it.each(['jpeg', 'png', 'webp'] as const)('sends a small %s unchanged', async (format) => {
    const file = photo(format, `image/${format}`);
    expect(await preparePhotoForUpload(file)).toBe(file);
    expect(encodes).toEqual([]);
  });

  it.each([MAX_UPLOAD_BYTES + 1, 4_600_000, 12_000_000])(
    'shrinks a %i byte photo to a sharp JPEG',
    async (size) => {
      const result = await preparePhotoForUpload(photo('jpeg', 'image/jpeg', size));
      expect(result.type).toBe('image/jpeg');
      expect(result.size).toBe(2_000_000);
      expect(encodes).toEqual([{ width: 2560, height: 1920, type: 'image/jpeg', quality: 0.85 }]);
    },
  );

  it('steps down only until the photo fits', async () => {
    encodedSize = (width, quality) => (width === 2560 && quality > 0.8 ? 5_000_000 : 3_000_000);
    const result = await preparePhotoForUpload(photo('jpeg', 'image/jpeg', 12_000_000));
    expect(result.size).toBe(3_000_000);
    expect(encodes).toHaveLength(2);
  });

  it('never enlarges a photo', async () => {
    decodable = { width: 800, height: 600 };
    await preparePhotoForUpload(photo('png', 'image/png', 5_000_000));
    expect(encodes[0]).toMatchObject({ width: 800, height: 600 });
  });

  it.each([
    ['HEIC', () => photo('heic', 'image/heic')],
    ['HEIC named as JPEG', () => photo('heic', 'image/jpeg')],
    ['JPEG without a type', () => photo('jpeg', '')],
  ])('converts a small %s that the browser can decode', async (_name, file) => {
    expect((await preparePhotoForUpload(file())).type).toBe('image/jpeg');
    expect(encodes).toHaveLength(1);
  });

  it('fails when the browser cannot decode the photo', async () => {
    decodable = null;
    await expect(preparePhotoForUpload(photo('heic', 'image/heic'))).rejects.toThrow();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
  });

  it('fails when no step fits', async () => {
    encodedSize = () => MAX_UPLOAD_BYTES + 1;
    await expect(preparePhotoForUpload(photo('jpeg', 'image/jpeg', 12_000_000))).rejects.toThrow();
  });
});
