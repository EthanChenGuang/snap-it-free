import { NextResponse } from 'next/server';
import { processPendingListingEvents } from '@/lib/alerts/process-events';
import { isAuthorizedCronRequest } from '@/lib/cron/authorize';
import { openAutoTranslation, type AutoTranslateReport } from '@/lib/listings/auto-translate';
import { createServiceClient } from '@/lib/supabase/service';

/** The most Vercel Hobby allows. The run itself ends its work after about 240 s (lib/listings/auto-translate.ts). */
export const maxDuration = 300;

/** One line per run; it holds counts, reasons and provider names, no listing text and no secrets. */
function logTranslation(report: AutoTranslateReport): void {
  const line = `[translate] ${JSON.stringify(report)}`;
  const healthy =
    report.enabled === false ||
    [report.events, report.catchUp].every(
      (phase) => phase && !('error' in phase) && phase.failed === 0 && [null, 'cap', 'time'].includes(phase.stopped),
    );
  if (healthy) console.log(line);
  else console.error(line);
}

/** D-106: Vercel Cron poller: translate new listings, match pending listing_events → alert_matches, then translate older ones. */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const startedAt = Date.now();
  try {
    const supabase = createServiceClient();
    const translation = await openAutoTranslation(supabase, startedAt);
    try {
      await translation.beforeMatching();
      const matching = await processPendingListingEvents(supabase, {
        waitForTranslation: translation.waitForTranslation,
      });
      await translation.catchUp();
      return NextResponse.json({ ...matching, translation: translation.report });
    } finally {
      logTranslation(translation.report);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Processing failed';
    console.error('match-alerts cron error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
