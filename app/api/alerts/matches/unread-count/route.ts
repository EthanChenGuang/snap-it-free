import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/supabase/auth';
import { restErrorResponse } from '@/lib/supabase/rest-error';
import { withRestRetry } from '@/lib/supabase/rest-retry';
import { createClient } from '@/lib/supabase/server';

/** The badge shows "9+" from ten on, and up to five alerts can find the same listing. */
const MAX_ROWS = 100;

/** D-113: listings with an unread match, for the BottomNav badge. Same `!inner` rule as the list in ../route.ts. */
export async function GET() {
  const user = await requireAuth();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error, status } = await withRestRetry(() =>
    supabase
      .from('alert_matches')
      .select('listing_id, listings!inner(id)')
      .eq('user_id', user.id)
      .is('read_at', null)
      .limit(MAX_ROWS),
  );

  if (error) {
    return restErrorResponse(error, { httpStatus: status });
  }

  return NextResponse.json({ count: new Set((data ?? []).map((row) => row.listing_id)).size });
}
