import type { ALLOWED_UPLOAD_MIME } from '@/lib/ugc/schemas';

type UploadMime = (typeof ALLOWED_UPLOAD_MIME)[number];

const PNG_SIGNATURE = '\x89PNG\r\n\x1a\n';
const JPEG_SIGNATURE = '\xff\xd8\xff';

/** Reads the format from the file's leading 12 bytes. Returns null unless uploads accept it. */
export function detectUploadMime(bytes: Uint8Array): UploadMime | null {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  if (head.startsWith(JPEG_SIGNATURE)) return 'image/jpeg';
  if (head.startsWith(PNG_SIGNATURE)) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  return null;
}
