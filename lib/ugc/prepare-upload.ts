import { detectUploadMime } from '@/lib/ugc/image-type';
import { ALLOWED_UPLOAD_MIME, MAX_UPLOAD_BYTES } from '@/lib/ugc/schemas';

/** Tried in order until the photo fits. The first keeps listing photos large and sharp. */
const ENCODE_STEPS = [
  { longestEdge: 2560, quality: 0.85 },
  { longestEdge: 2560, quality: 0.75 },
  { longestEdge: 2048, quality: 0.75 },
  { longestEdge: 1600, quality: 0.7 },
];

async function isAcceptedAsIs(file: File): Promise<boolean> {
  if (file.size > MAX_UPLOAD_BYTES) return false;
  if (!(ALLOWED_UPLOAD_MIME as readonly string[]).includes(file.type)) return false;
  // Phones can hand over HEIC content declared as JPEG, which the route refuses.
  return detectUploadMime(new Uint8Array(await file.slice(0, 12).arrayBuffer())) !== null;
}

/** An <img>, unlike createImageBitmap in older browsers, always applies the EXIF orientation. */
function decodePhoto(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Photo could not be decoded'));
    image.src = url;
  });
}

function encodeJpeg(image: HTMLImageElement, longestEdge: number, quality: number): Promise<Blob | null> {
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, longestEdge / Math.max(naturalWidth, naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));

  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  context.imageSmoothingQuality = 'high';
  // JPEG has no transparency; without this, clear areas of a PNG turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * Makes a photo acceptable to POST /api/ugc/upload. Small JPEG, PNG and WebP files pass unchanged;
 * anything else the browser can decode becomes a JPEG within MAX_UPLOAD_BYTES. Throws otherwise.
 */
export async function preparePhotoForUpload(file: File): Promise<File> {
  if (await isAcceptedAsIs(file)) return file;

  const url = URL.createObjectURL(file);
  try {
    const image = await decodePhoto(url);
    for (const { longestEdge, quality } of ENCODE_STEPS) {
      const blob = await encodeJpeg(image, longestEdge, quality);
      if (blob?.type === 'image/jpeg' && blob.size <= MAX_UPLOAD_BYTES) {
        return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
      }
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new Error('Photo could not be prepared for upload');
}
