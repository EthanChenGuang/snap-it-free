import { NextResponse } from 'next/server';
import { processPendingListingEvents } from '@/lib/alerts/process-events';
import { isAuthorizedCronRequest } from '@/lib/cron/authorize';
import { createServiceClient } from '@/lib/supabase/service';

export const maxDuration = 60;

/** D-106: Vercel Cron poller — match pending listing_events → alert_matches. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const supabase = createServiceClient();
    return NextResponse.json(await processPendingListingEvents(supabase));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Processing failed';
    console.error('match-alerts cron error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
