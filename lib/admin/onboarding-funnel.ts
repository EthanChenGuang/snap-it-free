import type { SupabaseClient } from '@supabase/supabase-js';
import { getOperatorDataClient } from '@/lib/admin/operator-access';
import {
  FUNNEL_ENDS,
  FUNNEL_STEPS,
  FUNNEL_VERSION,
  type FunnelEnd,
  type FunnelMode,
  type FunnelStep,
} from '@/lib/analytics/onboarding-funnel';
import { isMissingRelationError } from '@/lib/supabase/rest-error';
import { withRestRetry } from '@/lib/supabase/rest-retry';

/**
 * Operator report on the anonymous onboarding counters (.planning/quick/261224-onboarding-funnel/PLAN.md, part D).
 * It counts openings of the flow, not people. Reads `onboarding_funnel_daily` and no other table.
 */

/** A row stops counting here (migration 049), so its day is no longer a true count. */
export const FUNNEL_DAILY_CAP = 20_000;
/** Runs that must reach the account step before free onboarding is judged. */
const TARGET_RUNS = 400;
/** Eight weeks: free onboarding is judged then, even with fewer runs. */
const TARGET_DAYS = 56;
const MIN_SHOWN = 10;
const MIN_RUNS_FOR_PERCENT = 100;
const JUMP_MIN_STARTS = 50;
const JUMP_FACTOR = 3;
const JUMP_HISTORY_DAYS = 14;
/** With fewer days of data before it the median is 0, and every busy day after launch would look like a jump. */
const JUMP_MIN_DAYS_WITH_DATA = 8;
const PAGE_SIZE = 1000;

export type FunnelDailyRow = {
  /** Rome date, YYYY-MM-DD. */
  day: string;
  flow_version: number;
  mode: FunnelMode;
  from_step: string;
  to_step: string;
  runs: number;
};

/**
 * `few` stands for 1 to 9. `withheld` can be any number: showing it would give a hidden one away by subtraction.
 * Neither number ever leaves this module.
 */
export type ShownCount = { kind: 'exact'; value: number } | { kind: 'few' } | { kind: 'withheld' };

export type FunnelStepReport = {
  step: FunnelStep;
  reached: ShownCount;
  /** Reached this step and no later one; closing the paywall is leaving. Null when `moreOutThanIn`. */
  left: ShownCount | null;
  /** Null when `left` is hidden or unknown: it would give the hidden number away. */
  wentOn: ShownCount | null;
  /** Whole percent of `reached`; null below 100 runs and when `left` is hidden or unknown. */
  leftPercent: number | null;
  /** 95% margin of `leftPercent` in points, worst case; null below 100 runs. */
  marginPoints: number | null;
  /** Warning: more runs left this step than reached it, so its numbers cannot be trusted. */
  moreOutThanIn: boolean;
};

export type FlaggedDay = {
  day: string;
  /** `cap`: a row was full. `jump`: far more starts than in the 14 days before. */
  reasons: ('cap' | 'jump')[];
  /** Starts that day in both modes and all versions, which is what the jump check compares. */
  starts: ShownCount;
  /** Median starts a day in the 14 days before. */
  medianBefore: ShownCount;
  /** False: left out of every number in the report. */
  included: boolean;
};

export type FunnelReport = {
  mode: FunnelMode;
  version: number;
  /** Versions with data for this mode in these days, newest first. */
  versions: number[];
  from: string;
  to: string;
  /** No data at all for this mode and version, as opposed to days left out. */
  empty: boolean;
  starts: ShownCount;
  steps: FunnelStepReport[];
  /** Runs that ended without leaving. `paywall_closed` is not here: it is in `left` at `paywall`. */
  ends: { end: FunnelEnd; runs: ShownCount }[];
  /** The current flow version in this mode, over the last 56 days not left out, whatever days and version are shown. */
  target: {
    step: 'account';
    version: number;
    needed: number;
    reached: ShownCount;
    met: boolean;
    /** First day with a count of this version and mode; null before the first one. */
    startedOn: string | null;
    /** 56 full days have passed since then, the first one included. */
    timeUp: boolean;
  };
  /** Of the last 56 days, so also some before `from`: they matter for `target`. */
  flaggedDays: FlaggedDay[];
  /** Of the last 56 days. A jump needs 8 days with starts among the 14 before; the cap applies from the first day. */
  jumpCheck: {
    /** Whether the last day shown could be judged. */
    active: boolean;
    /** Days with starts that could not be judged. */
    uncheckedDays: string[];
  };
};

export type FunnelReportOptions = {
  now: Date;
  /** Full days, ending yesterday. */
  days: 7 | 28;
  mode: FunnelMode;
  /** Default: the newest version with data. */
  version?: number;
  /** Flagged days the operator wants counted after all. */
  includeDays?: readonly string[];
};

export type FunnelReportResult =
  | { status: 'ok'; report: FunnelReport }
  /** Not an operator, or no key to read with. */
  | { status: 'forbidden' }
  /** Migration 049 is not applied. */
  | { status: 'not_ready' }
  | { status: 'error' };

const romeDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });

function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** First and last day shown, first day of the target, and first day to load: the jump check looks 14 days further back. */
export function funnelWindow(now: Date, days: number): { loadFrom: string; targetFrom: string; from: string; to: string } {
  const to = addDays(romeDate.format(now), -1);
  const targetFrom = addDays(to, 1 - TARGET_DAYS);
  return { loadFrom: addDays(targetFrom, -JUMP_HISTORY_DAYS), targetFrom, from: addDays(to, 1 - days), to };
}

/** Half the width of a 95% interval at 50%, in points: 10 at 100 runs, 5 at 400. */
export function marginPoints(runs: number): number | null {
  return runs < MIN_RUNS_FOR_PERCENT ? null : Math.round(98 / Math.sqrt(runs));
}

const shown = (count: number): ShownCount => (count > 0 && count < MIN_SHOWN ? { kind: 'few' } : { kind: 'exact', value: count });

const sumRuns = (rows: readonly FunnelDailyRow[], matches: (row: FunnelDailyRow) => boolean) =>
  rows.reduce((sum, row) => (matches(row) ? sum + row.runs : sum), 0);

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Whole days that fake or lost counts have probably spoiled. Looks at every mode and version. */
function flagDays(
  rows: readonly FunnelDailyRow[],
  from: string,
  to: string,
  includeDays: readonly string[],
): Pick<FunnelReport, 'flaggedDays' | 'jumpCheck'> {
  const startsOn = new Map<string, number>();
  const capped = new Set<string>();
  for (const row of rows) {
    if (row.to_step === 'hook') startsOn.set(row.day, (startsOn.get(row.day) ?? 0) + row.runs);
    if (row.runs >= FUNNEL_DAILY_CAP) capped.add(row.day);
  }

  const flaggedDays: FlaggedDay[] = [];
  const jumpCheck: FunnelReport['jumpCheck'] = { active: false, uncheckedDays: [] };
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const starts = startsOn.get(day) ?? 0;
    const before = Array.from({ length: JUMP_HISTORY_DAYS }, (_, i) => startsOn.get(addDays(day, -1 - i)) ?? 0);
    jumpCheck.active = before.filter((count) => count > 0).length >= JUMP_MIN_DAYS_WITH_DATA;
    if (!jumpCheck.active && starts > 0) jumpCheck.uncheckedDays.push(day);
    const medianBefore = median(before);
    const reasons: FlaggedDay['reasons'] = [];
    if (capped.has(day)) reasons.push('cap');
    if (jumpCheck.active && starts >= JUMP_MIN_STARTS && starts > JUMP_FACTOR * medianBefore) reasons.push('jump');
    if (reasons.length === 0) continue;
    flaggedDays.push({ day, reasons, starts: shown(starts), medianBefore: shown(medianBefore), included: includeDays.includes(day) });
  }
  return { flaggedDays, jumpCheck };
}

function reportStep(step: FunnelStep, rows: readonly FunnelDailyRow[]): FunnelStepReport {
  const reached = sumRuns(rows, (row) => row.to_step === step);
  const movesOut = sumRuns(rows, (row) => row.from_step === step);
  const wentOn = movesOut - sumRuns(rows, (row) => row.from_step === step && row.to_step === 'paywall_closed');
  const moreOutThanIn = movesOut > reached;
  const left = moreOutThanIn ? null : shown(reached - wentOn);
  const margin = marginPoints(reached);
  return {
    step,
    reached: shown(reached),
    left,
    wentOn: left?.kind === 'exact' ? shown(wentOn) : null,
    leftPercent: left?.kind === 'exact' && margin !== null ? Math.round((100 * left.value) / reached) : null,
    marginPoints: margin,
    moreOutThanIn,
  };
}

const isHidden = (count: ShownCount | null | undefined) => count?.kind === 'few' || count?.kind === 'withheld';

/**
 * Starts minus ends is the sum of all exits, so a single hidden one could be worked out. Withholds the next smallest too:
 * the smallest of at least 10, or a zero when there is no other.
 */
function withholdSecondLeft(steps: FunnelStepReport[]): FunnelStepReport[] {
  if (steps.filter((s) => isHidden(s.left)).length !== 1) return steps;
  const size = ({ left }: FunnelStepReport) => (left?.kind === 'exact' ? left.value || Number.MAX_VALUE : Infinity);
  const smallest = Math.min(...steps.map(size));
  const second = smallest < Infinity ? steps.find((s) => size(s) === smallest) : null;
  return steps.map((s) => (s === second ? { ...s, left: { kind: 'withheld' }, wentOn: null, leftPercent: null } : s));
}

/**
 * The last steps have a balance of their own: runs reaching `account` (paid: `paywall`) minus the ends are the exits from there
 * on. With one of those hidden, the smaller end is withheld.
 */
function withholdEnd(ends: FunnelReport['ends'], steps: readonly FunnelStepReport[], mode: FunnelMode): FunnelReport['ends'] {
  const last: FunnelStep[] = mode === 'free' ? ['account', 'alerts'] : ['paywall'];
  if (steps.filter((s) => last.includes(s.step) && isHidden(s.left)).length !== 1) return ends;
  const extra: FunnelEnd = mode === 'free' ? 'finished_guest' : 'already_subscribed';
  return ends.map((end) => (end.end === extra ? { end: extra, runs: { kind: 'withheld' } } : end));
}

/** `rows` must cover `funnelWindow`; anything outside it is ignored. `startedOn` is the first day of the current version and mode. */
export function buildFunnelReport(
  rows: readonly FunnelDailyRow[],
  { now, days, mode, version, includeDays = [] }: FunnelReportOptions,
  startedOn: string | null,
): FunnelReport {
  const { from, to, targetFrom } = funnelWindow(now, days);
  const inWindow = rows.filter((row) => row.mode === mode && row.day >= from && row.day <= to);
  const versions = [...new Set(inWindow.map((row) => row.flow_version))].sort((a, b) => b - a);
  const chosen = version ?? versions[0] ?? FUNNEL_VERSION;
  const all = inWindow.filter((row) => row.flow_version === chosen);

  const { flaggedDays, jumpCheck } = flagDays(rows, targetFrom, to, includeDays);
  const leftOut = new Set(flaggedDays.filter((flag) => !flag.included).map((flag) => flag.day));
  const counted = all.filter((row) => !leftOut.has(row.day));

  const steps = withholdSecondLeft(
    FUNNEL_STEPS.filter((step) => mode === 'paid' || step !== 'paywall').map((step) => reportStep(step, counted)),
  );
  const ends = FUNNEL_ENDS.filter(
    (end) => end !== 'paywall_closed' && (mode === 'free') === (end === 'finished' || end === 'finished_guest'),
  );
  const atAccount = sumRuns(
    rows,
    (row) =>
      row.to_step === 'account' &&
      row.mode === mode &&
      row.flow_version === FUNNEL_VERSION &&
      row.day >= targetFrom &&
      row.day <= to &&
      !leftOut.has(row.day),
  );

  return {
    mode,
    version: chosen,
    versions,
    from,
    to,
    empty: all.length === 0,
    starts: shown(sumRuns(counted, (row) => row.to_step === 'hook')),
    steps,
    ends: withholdEnd(ends.map((end) => ({ end, runs: shown(sumRuns(counted, (row) => row.to_step === end)) })), steps, mode),
    target: {
      step: 'account',
      version: FUNNEL_VERSION,
      needed: TARGET_RUNS,
      reached: shown(atAccount),
      met: atAccount >= TARGET_RUNS,
      startedOn,
      timeUp: startedOn !== null && startedOn <= targetFrom,
    },
    flaggedDays,
    jumpCheck,
  };
}

/** Every row of these days, or null while the table does not exist. The days are over, so pages cannot shift. */
async function readDailyRows(supabase: SupabaseClient, from: string, to: string): Promise<FunnelDailyRow[] | null> {
  const rows: FunnelDailyRow[] = [];
  for (;;) {
    const { data, error } = await withRestRetry(() =>
      supabase
        .from('onboarding_funnel_daily')
        .select('day, flow_version, mode, from_step, to_step, runs')
        .gte('day', from)
        .lte('day', to)
        .order('day')
        .order('flow_version')
        .order('mode')
        .order('from_step')
        .order('to_step')
        .range(rows.length, rows.length + PAGE_SIZE - 1),
    );
    if (isMissingRelationError(error?.code)) return null;
    if (error) throw new Error(error.message);
    // Only an empty page is the end: the database may return fewer rows than asked for.
    if (!data?.length) return rows;
    rows.push(...(data as FunnelDailyRow[]));
  }
}

/** The first day the current flow version was counted in this mode, however long ago. */
async function readStartDay(supabase: SupabaseClient, mode: FunnelMode): Promise<string | null> {
  const { data, error } = await withRestRetry(() =>
    supabase
      .from('onboarding_funnel_daily')
      .select('day')
      .eq('flow_version', FUNNEL_VERSION)
      .eq('mode', mode)
      .order('day')
      .limit(1),
  );
  if (error) throw new Error(error.message);
  return data?.[0]?.day ?? null;
}

/** The report for a signed-in operator. Never throws. */
export async function loadFunnelReport(options: FunnelReportOptions): Promise<FunnelReportResult> {
  try {
    const supabase = await getOperatorDataClient();
    if (!supabase) return { status: 'forbidden' };
    const { loadFrom, to } = funnelWindow(options.now, options.days);
    const rows = await readDailyRows(supabase, loadFrom, to);
    if (!rows) return { status: 'not_ready' };
    return { status: 'ok', report: buildFunnelReport(rows, options, await readStartDay(supabase, options.mode)) };
  } catch (error) {
    console.error('[admin/onboarding-funnel] read failed:', error instanceof Error ? error.message : 'unknown error');
    return { status: 'error' };
  }
}
