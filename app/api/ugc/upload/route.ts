import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/supabase/auth';
import { createClient } from '@/lib/supabase/server';
import { stripExif } from '@/lib/ugc/exif-strip';
import { detectUploadMime } from '@/lib/ugc/image-type';
import { ALLOWED_UPLOAD_MIME, MAX_UPLOAD_BYTES } from '@/lib/ugc/schemas';

/** Leaves a trace of every refused upload. No user id, file name or storage message (it may hold a path). */
function reject(status: number, error: string, reason: string, file?: File) {
  const detail = { status, reason, type: file?.type.slice(0, 40), size: file?.size };
  console.warn('[ugc/upload] rejected', JSON.stringify(detail));
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const user = await requireAuth();
  if (!user) {
    return reject(401, 'Unauthorized', 'signed out');
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return reject(400, 'Invalid form', 'malformed form');
  }
  const file = formData.get('photo');
  if (!(file instanceof File)) {
    return reject(400, 'Missing photo', 'missing photo');
  }

  if (!ALLOWED_UPLOAD_MIME.includes(file.type as (typeof ALLOWED_UPLOAD_MIME)[number])) {
    return reject(400, 'Invalid file type', 'type not accepted', file);
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return reject(400, 'File too large', 'too large', file);
  }

  const inputBuffer = Buffer.from(await file.arrayBuffer());
  // The declared type is only a claim; the decoder must not see anything else.
  if (!detectUploadMime(inputBuffer)) {
    return reject(400, 'Invalid file type', 'content not accepted', file);
  }

  let clean: Buffer;
  try {
    clean = await stripExif(inputBuffer);
  } catch {
    return reject(400, 'Invalid image', 'cannot decode', file);
  }

  const supabase = await createClient();
  const path = `${user.id}/${randomUUID()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from('ugc-photos')
    .upload(path, clean, { contentType: 'image/jpeg', upsert: false });

  if (uploadError) {
    return reject(500, uploadError.message, `storage ${uploadError.statusCode ?? 'error'}`, file);
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from('ugc-photos').getPublicUrl(path);

  return NextResponse.json({ photoUrl: publicUrl });
}
