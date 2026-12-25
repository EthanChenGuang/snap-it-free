import type { FunnelMode } from '@/lib/analytics/onboarding-funnel';
import { adminRoutes } from '@/lib/admin/dashboard-links';

/** What /admin/onboarding shows, kept in its address. Imported by the browser: types only from the report. */
export type FunnelQuery = {
  days: 7 | 28;
  mode: FunnelMode;
  /** Undefined: the newest version with data. */
  version?: number;
  /** Flagged days counted after all. */
  includeDays: string[];
};

type RawParams = Record<string, string | string[] | undefined>;

/** The report looks at 56 days, so more than that cannot be meant. */
const MAX_INCLUDED_DAYS = 56;

/** Anything unknown falls back to the default view. */
export function parseFunnelQuery(params: RawParams): FunnelQuery {
  const one = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) ?? '';
  };
  const version = /^\d{1,2}$/.test(one('version')) ? Number(one('version')) : 0;
  const days = one('include').split(',').filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day));
  return {
    days: one('days') === '7' ? 7 : 28,
    mode: one('mode') === 'paid' ? 'paid' : 'free',
    ...(version > 0 && { version }),
    includeDays: [...new Set(days)].sort().slice(0, MAX_INCLUDED_DAYS),
  };
}

export function funnelHref({ days, mode, version, includeDays }: FunnelQuery): string {
  const params = [
    days === 7 && 'days=7',
    mode === 'paid' && 'mode=paid',
    version && `version=${version}`,
    includeDays.length > 0 && `include=${includeDays.join(',')}`,
  ].filter(Boolean);
  return params.length ? `${adminRoutes.onboarding}?${params.join('&')}` : adminRoutes.onboarding;
}
