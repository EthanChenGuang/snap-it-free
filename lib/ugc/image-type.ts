import type { ALLOWED_UPLOAD_MIME } from '@/lib/ugc/schemas';

type UploadMime = (typeof ALLOWED_UPLOAD_MIME)[number];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/** Reads the format from the file's leading bytes. Returns null unless uploads accept it. */
export function detectUploadMime(bytes: Buffer): UploadMime | null {
  if (bytes.subarray(0, 3).equals(JPEG_SIGNATURE)) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'image/png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}
