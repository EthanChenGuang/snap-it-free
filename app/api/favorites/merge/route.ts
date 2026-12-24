import { NextResponse } from 'next/server';
import { MergeFavoritesSchema } from '@/lib/favorites/schemas';
import { requireAuth } from '@/lib/supabase/auth';
import { restErrorResponse } from '@/lib/supabase/rest-error';
import { withRestRetry } from '@/lib/supabase/rest-retry';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service';

/** Postgres: foreign key violation. */
const LISTING_IS_GONE = '23503';

export async function POST(request: Request) {
  const user = await requireAuth();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = MergeFavoritesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { owner, listingIds } = parsed.data;
  if (owner && owner !== user.id) {
    return NextResponse.json({ error: 'Signed in as someone else' }, { status: 409 });
  }
  if (listingIds.length === 0) {
    return NextResponse.json({ ok: true, merged: 0, gone: [] });
  }

  const supabase = await createClient();
  const save = (ids: string[]) =>
    withRestRetry(() =>
      supabase.from('user_favorites').upsert(
        ids.map((listingId) => ({ user_id: user.id, listing_id: listingId })),
        { onConflict: 'user_id,listing_id', ignoreDuplicates: true },
      ),
    );

  const { error } = await save(listingIds);
  if (error?.code !== LISTING_IS_GONE) {
    return error ? restErrorResponse(error) : NextResponse.json({ ok: true, merged: listingIds.length, gone: [] });
  }

  // One listing that was deleted meanwhile must not keep the others out. The service role is asked which exist:
  // the person's own rights hide listings that are expired or reserved, and those are not gone.
  const { data, error: lookupError } = await createServiceClient().from('listings').select('id').in('id', listingIds);
  if (lookupError) return restErrorResponse(lookupError);
  const existing = new Set((data ?? []).map((row) => String(row.id)));
  const [kept, gone] = [listingIds.filter((id) => existing.has(id.toLowerCase())), listingIds.filter((id) => !existing.has(id.toLowerCase()))];
  if (kept.length > 0) {
    const { error: secondError } = await save(kept);
    if (secondError) return restErrorResponse(secondError);
  }
  return NextResponse.json({ ok: true, merged: kept.length, gone });
}
