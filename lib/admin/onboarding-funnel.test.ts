import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const access = vi.hoisted(() => ({ getOperatorDataClient: vi.fn() }));
vi.mock('@/lib/admin/operator-access', () => access);

import { FUNNEL_VERSION } from '@/lib/analytics/onboarding-funnel';
import {
  FUNNEL_DAILY_CAP,
  buildFunnelReport,
  funnelWindow,
  loadFunnelReport,
  marginPoints,
  type FunnelDailyRow,
  type FunnelReport,
  type FunnelReportOptions,
} from './onboarding-funnel';

// 2026-12-24 in Rome, so the last full day is the 23rd.
const NOW = new Date('2026-12-24T10:00:00Z');
const DAY = '2026-12-23';

type Move = [from: string, to: string, runs: number];
const rowsOn = (day: string, moves: Move[], mode: 'free' | 'paid' = 'free', version = FUNNEL_VERSION): FunnelDailyRow[] =>
  moves.map(([from_step, to_step, runs]) => ({ day, flow_version: version, mode, from_step, to_step, runs }));

const daysBefore = (count: number, before = DAY) =>
  Array.from({ length: count }, (_, i) => {
    const date = new Date(`${before}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - i - 1);
    return date.toISOString().slice(0, 10);
  });
/** Earlier starts in the mode not under test, so that no day counts as a jump by accident. */
const history = (mode: 'free' | 'paid') => daysBefore(14).flatMap((day) => rowsOn(day, [['start', 'hook', 1000]], mode));

const build = (rows: FunnelDailyRow[], options: Partial<FunnelReportOptions> = {}): FunnelReport =>
  buildFunnelReport([...history(options.mode === 'paid' ? 'free' : 'paid'), ...rows], { now: NOW, days: 7, mode: 'free', ...options }, null);
const step = (report: FunnelReport, name: string) => {
  const found = report.steps.find((s) => s.step === name);
  if (!found) throw new Error(`no step ${name}`);
  return found;
};
const exact = (value: number) => ({ kind: 'exact', value });
const few = { kind: 'few' };

describe('funnelWindow', () => {
  it('ends yesterday in Rome, and loads the 56 days of the target plus 14 for the jump check', () => {
    const rest = { loadFrom: '2026-10-15', targetFrom: '2026-10-29', to: '2026-12-23' };
    expect(funnelWindow(NOW, 7)).toEqual({ ...rest, from: '2026-12-17' });
    expect(funnelWindow(NOW, 28)).toEqual({ ...rest, from: '2026-11-26' });
  });

  it('uses the Rome date around midnight, in winter and in summer', () => {
    expect(funnelWindow(new Date('2026-12-24T22:59:00Z'), 7).to).toBe('2026-12-23');
    expect(funnelWindow(new Date('2026-12-24T23:01:00Z'), 7).to).toBe('2026-12-24');
    expect(funnelWindow(new Date('2026-07-01T21:59:00Z'), 7).to).toBe('2026-06-30');
    expect(funnelWindow(new Date('2026-07-01T22:01:00Z'), 7).to).toBe('2026-07-01');
  });

  it('counts calendar days across the clock change', () => {
    expect(funnelWindow(new Date('2026-10-26T10:00:00Z'), 7)).toMatchObject({ from: '2026-10-19', to: '2026-10-25' });
  });
});

describe('arithmetic', () => {
  it('adds up reached, left and went on, over several days', () => {
    const report = build([
      ...rowsOn('2026-12-22', [['start', 'hook', 100], ['hook', 'how', 60]]),
      ...rowsOn(DAY, [['start', 'hook', 100], ['hook', 'how', 70]]),
    ]);
    expect(report.starts).toEqual(exact(200));
    expect(step(report, 'hook')).toEqual({
      step: 'hook', reached: exact(200), left: exact(70), wentOn: exact(130), leftPercent: 35, marginPoints: 7, moreOutThanIn: false,
    });
    expect(step(report, 'how')).toMatchObject({ reached: exact(130), left: exact(130), wentOn: exact(0), leftPercent: 100 });
  });

  it('counts a skip and a step the visitor never saw as moving on', () => {
    const report = build(rowsOn(DAY, [
      ['start', 'hook', 200], ['hook', 'preview', 50], ['hook', 'how', 100],
      ['how', 'weekly', 100], ['weekly', 'map', 100], ['map', 'favorites', 100], ['favorites', 'trust', 100],
    ]));
    expect(step(report, 'hook')).toMatchObject({ left: exact(50), wentOn: exact(150) });
    expect(step(report, 'contact')).toMatchObject({ reached: exact(0), left: exact(0), wentOn: exact(0), leftPercent: null });
    expect(step(report, 'trust').reached).toEqual(exact(100));
    expect(step(report, 'preview').reached).toEqual(exact(50));
  });

  it('counts the free ends as moving on and lists each one', () => {
    const report = build(rowsOn(DAY, [
      ['preview', 'account', 200], ['account', 'alerts', 100], ['account', 'finished_guest', 40], ['account', 'finished', 20],
      ['alerts', 'finished', 80],
    ]));
    expect(step(report, 'account')).toMatchObject({ reached: exact(200), left: exact(40), wentOn: exact(160), leftPercent: 20 });
    expect(step(report, 'alerts')).toMatchObject({ reached: exact(100), left: exact(20), wentOn: exact(80) });
    expect(report.ends).toEqual([
      { end: 'finished', runs: exact(100) },
      { end: 'finished_guest', runs: exact(40) },
    ]);
  });

  it('counts closing the paywall as leaving there, together with those who just went away', () => {
    const report = build(rowsOn(DAY, [
      ['alerts', 'paywall', 200], ['paywall', 'paywall_closed', 90], ['paywall', 'checkout', 60], ['paywall', 'already_subscribed', 20],
    ], 'paid'), { mode: 'paid' });
    expect(step(report, 'paywall')).toMatchObject({ reached: exact(200), left: exact(120), wentOn: exact(80), leftPercent: 60 });
    expect(report.ends).toEqual([
      { end: 'checkout', runs: exact(60) },
      { end: 'already_subscribed', runs: exact(20) },
    ]);
  });

  it('keeps free, paid and flow versions apart', () => {
    const rows = [
      ...rowsOn(DAY, [['start', 'hook', 100]]),
      ...rowsOn(DAY, [['start', 'hook', 200]], 'paid'),
      ...rowsOn(DAY, [['start', 'hook', 300]], 'free', 2),
    ];
    expect(build(rows, { version: 1 })).toMatchObject({ version: 1, versions: [2, 1], starts: exact(100) });
    expect(build(rows, { version: 2 }).starts).toEqual(exact(300));
    expect(build(rows, { mode: 'paid' }).starts).toEqual(exact(200));
    expect(build(rows).version).toBe(2); // the newest one with data
    expect(build(rows).steps.map((s) => s.step)).not.toContain('paywall');
    expect(build(rows, { mode: 'paid' }).steps.at(-1)?.step).toBe('paywall');
  });

  it('ignores today and days before the window', () => {
    const report = build([
      ...rowsOn('2026-12-24', [['start', 'hook', 500]]),
      ...rowsOn('2026-12-16', [['start', 'hook', 500]]),
      ...rowsOn('2026-12-17', [['start', 'hook', 30]]),
    ]);
    expect(report.starts).toEqual(exact(30));
  });

  it('says when there is no data', () => {
    const report = buildFunnelReport([], { now: NOW, days: 7, mode: 'free' }, null);
    expect(report).toMatchObject({ empty: true, version: FUNNEL_VERSION, versions: [], starts: exact(0), flaggedDays: [] });
    expect(report.steps).toHaveLength(13);
    expect(build(rowsOn(DAY, [['start', 'hook', 1]])).empty).toBe(false);
  });
});

describe('small counts', () => {
  it.each([[0, exact(0)], [1, few], [9, few], [10, exact(10)]])('shows %i as intended', (runs, shown) => {
    expect(build(runs ? rowsOn(DAY, [['start', 'hook', runs]]) : []).starts).toEqual(shown);
  });

  it('does not let a hidden "left" be subtracted or read from a percentage', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 150], ['hook', 'how', 147]]));
    expect(step(report, 'hook')).toMatchObject({ reached: exact(150), left: few, wentOn: null, leftPercent: null });
  });

  it('shows "went on" when nobody left', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 150], ['hook', 'how', 150]]));
    expect(step(report, 'hook')).toMatchObject({ left: exact(0), wentOn: exact(150), leftPercent: 0 });
  });

  it('never puts a hidden number anywhere in the report', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 7], ['hook', 'how', 4]]));
    expect(JSON.stringify(report.steps)).not.toMatch(/"value":[1-9]\b/);
    expect(JSON.stringify(report.starts)).toBe('{"kind":"few"}');
  });
});

describe('one hidden "left" count', () => {
  const withheld = { kind: 'withheld' };
  /** Reached 655 at the account step: 90 left, 140 chose "not now", 95 finished there, 330 went to alerts, where 8 left. */
  const tail: Move[] = [
    ['preview', 'account', 655], ['account', 'alerts', 330], ['account', 'finished', 95], ['account', 'finished_guest', 140], ['alerts', 'finished', 322],
  ];
  const lefts = (report: FunnelReport) => report.steps.flatMap((s) => (s.left?.kind === 'exact' && s.left.value === 0 ? [] : [[s.step, s.left]]));

  it('withholds the next smallest one, and what would give it back', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 1000], ['hook', 'how', 300], ['hook', 'preview', 400], ['how', 'preview', 285], ...tail]));
    // Left: hook 300, how 15, preview 30, account 90, alerts 8.
    expect(lefts(report)).toEqual([
      ['hook', exact(300)], ['how', withheld], ['preview', exact(30)], ['account', exact(90)], ['alerts', few],
    ]);
    expect(step(report, 'how')).toMatchObject({ reached: exact(300), wentOn: null, leftPercent: null });
  });

  it('takes the first of two equal ones, and never a zero while there is another', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 115], ['hook', 'how', 110], ['how', 'weekly', 90], ['weekly', 'map', 70], ['map', 'preview', 70], ['preview', 'account', 70], ['account', 'finished', 70]]));
    expect(lefts(report)).toEqual([['hook', few], ['how', withheld], ['weekly', exact(20)]]);
  });

  it('withholds a zero when nothing else is left', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 105], ['hook', 'preview', 100], ['preview', 'account', 100], ['account', 'finished', 100]]));
    expect(lefts(report)).toEqual([['hook', few], ['how', withheld]]);
  });

  it('withholds nothing when none or several are hidden', () => {
    const none = build(rowsOn(DAY, [['start', 'hook', 100], ['hook', 'how', 80]]));
    const two = build(rowsOn(DAY, [['start', 'hook', 100], ['hook', 'how', 95], ['how', 'weekly', 90], ['weekly', 'map', 70]]));
    expect(JSON.stringify([none, two])).not.toContain('withheld');
  });

  it('withholds "not now" when the ends would give away the exits at account or alerts', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 700], ['hook', 'preview', 680], ...tail]));
    // 655 reached - 90 left - 417 finished - 140 not now = the 8 hidden at alerts.
    expect(report.ends).toEqual([{ end: 'finished', runs: exact(417) }, { end: 'finished_guest', runs: withheld }]);
  });

  it('keeps "not now" when both account and alerts are hidden, or neither', () => {
    const both = build(rowsOn(DAY, [['preview', 'account', 100], ['account', 'alerts', 60], ['account', 'finished_guest', 35], ['alerts', 'finished', 55]]));
    expect(both.ends[1]).toEqual({ end: 'finished_guest', runs: exact(35) });
    const neither = build(rowsOn(DAY, [['preview', 'account', 100], ['account', 'alerts', 50], ['account', 'finished_guest', 30], ['alerts', 'finished', 30]]));
    expect(neither.ends[1]).toEqual({ end: 'finished_guest', runs: exact(30) });
  });

  it('withholds the existing subscribers when the ends would give away the exits at the paywall', () => {
    const paid = (closed: number) => build(rowsOn(DAY, [
      ['alerts', 'paywall', 200], ['paywall', 'paywall_closed', closed], ['paywall', 'checkout', 180 - closed], ['paywall', 'already_subscribed', 20],
    ], 'paid'), { mode: 'paid' }).ends;
    expect(paid(5)).toEqual([{ end: 'checkout', runs: exact(175) }, { end: 'already_subscribed', runs: withheld }]);
    expect(paid(50)[1]).toEqual({ end: 'already_subscribed', runs: exact(20) });
  });
});

describe('percentages and margins', () => {
  it('needs 100 runs at that step', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 100], ['hook', 'how', 99], ['hook', 'weekly', 1], ['how', 'weekly', 50]]));
    expect(step(report, 'hook').marginPoints).toBe(10);
    expect(step(report, 'how')).toMatchObject({ reached: exact(99), left: exact(49), leftPercent: null, marginPoints: null });
  });

  it.each([[99, null], [100, 10], [120, 9], [400, 5], [535, 4], [1120, 3]])('gives the margin of the plan and the design for %i runs', (runs, margin) => {
    expect(marginPoints(runs)).toBe(margin);
  });
});

describe('the 400-run target', () => {
  const at = (runs: number, day = DAY) => rowsOn(day, [['preview', 'account', runs]]);
  const target = (rows: FunnelDailyRow[], options: Partial<FunnelReportOptions> = {}, startedOn: string | null = '2026-12-01') =>
    buildFunnelReport([...history('paid'), ...rows], { now: NOW, days: 7, mode: 'free', ...options }, startedOn).target;

  it('is met at 400 runs', () => {
    expect(target(at(399))).toEqual({
      step: 'account', version: FUNNEL_VERSION, needed: 400, reached: exact(399), met: false, startedOn: '2026-12-01', timeUp: false,
    });
    expect(target(at(400)).met).toBe(true);
    expect(target(at(5))).toMatchObject({ reached: few, met: false });
  });

  it.each([7, 28] as const)('counts 56 days back whatever the report shows (%i days)', (days) => {
    const rows = [...at(100, '2026-10-28'), ...at(150, '2026-10-29'), ...at(250)];
    expect(target(rows, { days })).toMatchObject({ reached: exact(400), met: true });
  });

  it('counts the current version and the mode of the report only', () => {
    const rows = [
      ...at(100),
      ...rowsOn(DAY, [['preview', 'account', 200]], 'free', FUNNEL_VERSION + 1),
      ...rowsOn(DAY, [['preview', 'account', 300]], 'paid'),
    ];
    expect(target(rows)).toMatchObject({ reached: exact(100), version: FUNNEL_VERSION });
    expect(target(rows, { version: FUNNEL_VERSION + 1 }).reached).toEqual(exact(100));
  });

  it('leaves out a flagged day before the days shown, names it, and counts it once included', () => {
    const early = '2026-11-01';
    const rows = [...at(400, early), ...rowsOn(early, [['how', 'weekly', FUNNEL_DAILY_CAP]]), ...at(20)];
    const report = (includeDays: string[]) =>
      buildFunnelReport([...history('paid'), ...rows], { now: NOW, days: 7, mode: 'free', includeDays }, early);
    expect(report([])).toMatchObject({ target: { reached: exact(20) }, flaggedDays: [{ day: early, included: false }] });
    expect(report([early]).target).toMatchObject({ reached: exact(420), met: true });
  });

  it.each([
    ['2026-10-30', false], // 55 full days
    ['2026-10-29', true], // 56
    ['2026-09-01', true],
    ['2026-12-24', false], // today
    [null, false],
  ])('started on %s: the eight weeks are over is %s', (startedOn, timeUp) => {
    expect(target([], {}, startedOn)).toMatchObject({ startedOn, timeUp });
  });
});

describe('warnings and days left out', () => {
  it('warns when more runs leave a step than reach it, and shows no made-up numbers for it', () => {
    const report = build(rowsOn(DAY, [['start', 'hook', 100], ['hook', 'how', 120]]));
    expect(step(report, 'hook')).toMatchObject({ moreOutThanIn: true, left: null, wentOn: null, leftPercent: null });
    expect(step(report, 'how').moreOutThanIn).toBe(false);
  });

  it('counts closing the paywall as a move out for that warning', () => {
    const report = build(rowsOn(DAY, [['alerts', 'paywall', 100], ['paywall', 'paywall_closed', 80], ['paywall', 'checkout', 40]], 'paid'), { mode: 'paid' });
    expect(step(report, 'paywall')).toMatchObject({ moreOutThanIn: true, left: null });
  });

  it('leaves out the whole day when any row reached the cap, in either mode', () => {
    const rows = [
      ...rowsOn('2026-12-22', [['start', 'hook', 50], ['hook', 'how', 40]]),
      ...rowsOn(DAY, [['start', 'hook', 60], ['preview', 'account', 400]]),
      ...rowsOn(DAY, [['how', 'weekly', FUNNEL_DAILY_CAP]], 'paid'),
    ];
    const report = build(rows);
    expect(report.flaggedDays).toEqual([
      { day: DAY, reasons: ['cap'], starts: exact(60), medianBefore: exact(1000), included: false },
    ]);
    expect(report.starts).toEqual(exact(50));
    expect(report.target).toMatchObject({ reached: exact(0), met: false });

    const again = build(rows, { includeDays: [DAY] });
    expect(again.flaggedDays).toMatchObject([{ day: DAY, included: true }]);
    expect(again.starts).toEqual(exact(110));
    expect(again.target.met).toBe(true);
  });

  it('does not flag a row one below the cap', () => {
    expect(build(rowsOn(DAY, [['how', 'weekly', FUNNEL_DAILY_CAP - 1]])).flaggedDays).toEqual([]);
  });

  const quiet = (perDay: number) => daysBefore(14).flatMap((day) => rowsOn(day, [['start', 'hook', perDay]]));
  const flagged = (rows: FunnelDailyRow[]) => buildFunnelReport(rows, { now: NOW, days: 7, mode: 'free' }, null).flaggedDays;

  it.each([
    [20, 60, false], // exactly three times
    [20, 61, true],
    [10, 49, false], // fewer than 50 starts
    [10, 50, true],
  ])('with a median of %i starts, %i starts is a jump: %s', (median, starts, jump) => {
    const days = flagged([...quiet(median), ...rowsOn(DAY, [['start', 'hook', starts]])]);
    expect(days.map((d) => [d.day, d.reasons])).toEqual(jump ? [[DAY, ['jump']]] : []);
  });

  it('averages the two middle days, and counts days without rows as zero', () => {
    // Sorted: six days without rows, then 10, 30 and six times 40. The median is 20.
    const quietDays = daysBefore(8).flatMap((day, i) => rowsOn(day, [['start', 'hook', [10, 30][i] ?? 40]]));
    expect(flagged([...quietDays, ...rowsOn(DAY, [['start', 'hook', 61]])])).toMatchObject([{ day: DAY, reasons: ['jump'] }]);
    expect(flagged([...quietDays, ...rowsOn(DAY, [['start', 'hook', 60]])])).toEqual([]);
  });

  describe('until 8 of the 14 days before have data', () => {
    const launch = (daysOfData: number, starts = 5000) =>
      buildFunnelReport(
        [...daysBefore(daysOfData).flatMap((day) => rowsOn(day, [['start', 'hook', 10]])), ...rowsOn(DAY, [['start', 'hook', starts]])],
        { now: NOW, days: 7, mode: 'free' },
        null,
      );

    it('does not judge jumps, and says for which days', () => {
      const report = launch(7);
      expect(report.flaggedDays).toEqual([]);
      expect(report.jumpCheck).toEqual({ active: false, uncheckedDays: [...daysBefore(7).reverse(), DAY] });
    });

    it('judges from the eighth day on', () => {
      const report = launch(8);
      expect(report.flaggedDays).toMatchObject([{ day: DAY, reasons: ['jump'] }]);
      expect(report.jumpCheck).toEqual({ active: true, uncheckedDays: daysBefore(8).reverse() });
    });

    it('applies the cap from the first day', () => {
      expect(launch(0, FUNNEL_DAILY_CAP).flaggedDays).toMatchObject([{ day: DAY, reasons: ['cap'] }]);
    });

    it('is not active, with nothing to list, without data', () => {
      expect(buildFunnelReport([], { now: NOW, days: 7, mode: 'free' }, null).jumpCheck).toEqual({ active: false, uncheckedDays: [] });
    });
  });

  it('compares starts of both modes and all versions, so a release that changes them is not a jump', () => {
    const rows = [...quiet(100), ...rowsOn(DAY, [['start', 'hook', 100]], 'paid', 2)];
    expect(buildFunnelReport(rows, { now: NOW, days: 7, mode: 'paid' }, null).flaggedDays).toEqual([]);
  });

  it('names the median it compared with, and hides a small one', () => {
    const jump = (perDay: number) => flagged([...quiet(perDay), ...rowsOn(DAY, [['start', 'hook', 500]])])[0]?.medianBefore;
    expect(jump(41)).toEqual(exact(41));
    expect(jump(9)).toEqual(few);
  });

  it('gives both reasons at once', () => {
    expect(flagged([...quiet(10), ...rowsOn(DAY, [['start', 'hook', FUNNEL_DAILY_CAP]])])).toMatchObject([{ reasons: ['cap', 'jump'] }]);
  });

  it('is not empty when every day with data was left out', () => {
    const report = buildFunnelReport([...quiet(10), ...rowsOn(DAY, [['start', 'hook', FUNNEL_DAILY_CAP]], 'paid')], { now: NOW, days: 7, mode: 'paid' }, null);
    expect(report).toMatchObject({ empty: false, starts: exact(0) });
  });

  it('uses the cap written in migration 049', () => {
    const sql = readFileSync(path.resolve(__dirname, '../../supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql'), 'utf8');
    expect(sql).toContain(`f.runs < ${FUNNEL_DAILY_CAP}`);
  });
});

describe('loadFunnelReport', () => {
  type Call = { table: string; from: string; to: string; order: string[]; range: [number, number]; eq: [string, unknown][] };
  let calls: Call[];

  /** A stand-in for PostgREST that never returns more than `maxRows`, as the hosted one does. */
  function client(rows: FunnelDailyRow[], { maxRows = 1000, error = null as null | { code?: string; message: string } } = {}) {
    return {
      from: (table: string) => {
        const call: Call = { table, from: '', to: '', order: [], range: [0, 0], eq: [] };
        const query = {
          select: () => query,
          gte: (_: string, day: string) => ((call.from = day), query),
          lte: (_: string, day: string) => ((call.to = day), query),
          order: (column: string) => (call.order.push(column), query),
          eq: (column: string, value: unknown) => (call.eq.push([column, value]), query),
          limit: () => {
            calls.push(call);
            const first = rows.filter((r) => call.eq.every(([k, v]) => r[k as keyof FunnelDailyRow] === v)).map((r) => r.day).sort()[0];
            return Promise.resolve(error ? { data: null, error } : { data: first ? [{ day: first }] : [], error: null });
          },
          range: (a: number, b: number) => {
            call.range = [a, b];
            calls.push(call);
            const inRange = rows.filter((r) => r.day >= call.from && r.day <= call.to);
            return Promise.resolve(error ? { data: null, error } : { data: inRange.slice(a, Math.min(b + 1, a + maxRows)), error: null });
          },
        };
        return query;
      },
    };
  }

  beforeEach(() => {
    calls = [];
    access.getOperatorDataClient.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  const load = () => loadFunnelReport({ now: NOW, days: 28, mode: 'free', includeDays: [DAY] });

  it('refuses anyone who is not an operator', async () => {
    access.getOperatorDataClient.mockResolvedValue(null);
    expect(await load()).toEqual({ status: 'forbidden' });
  });

  it.each([1000, 300])('reads every row when the database returns at most %i at a time', async (maxRows) => {
    const many = Array.from({ length: 2500 }, (_, i) => rowsOn(DAY, [['start', 'hook', 1]], 'free', 1).map((r) => ({ ...r, runs: 1 + (i % 2) }))[0]);
    access.getOperatorDataClient.mockResolvedValue(client(many, { maxRows }));
    const result = await load();
    expect(result).toMatchObject({ status: 'ok', report: { starts: exact(3750) } });
    expect(new Set(calls.map((c) => c.table))).toEqual(new Set(['onboarding_funnel_daily']));
    expect(calls.find((c) => c.from)).toMatchObject({
      from: '2026-10-15', to: '2026-12-23', order: ['day', 'flow_version', 'mode', 'from_step', 'to_step'], range: [0, 999],
    });
  });

  it('finds the day counting started even when it is longer ago than the rows it reads', async () => {
    access.getOperatorDataClient.mockResolvedValue(client([
      ...rowsOn('2026-01-01', [['start', 'hook', 1]], 'paid'),
      ...rowsOn('2026-01-02', [['start', 'hook', 1]], 'free', FUNNEL_VERSION + 1),
      ...rowsOn('2026-09-01', [['start', 'hook', 1]]),
      ...rowsOn(DAY, [['start', 'hook', 1]]),
    ]));
    expect(await load()).toMatchObject({ status: 'ok', report: { target: { startedOn: '2026-09-01', timeUp: true } } });
  });

  it.each(['PGRST205', '42P01'])('says so while the table does not exist (%s)', async (code) => {
    access.getOperatorDataClient.mockResolvedValue(client([], { error: { code, message: 'missing' } }));
    expect(await load()).toEqual({ status: 'not_ready' });
  });

  it('answers with an error status when the read fails or throws', async () => {
    access.getOperatorDataClient.mockResolvedValue(client([], { error: { message: 'boom' } }));
    expect(await load()).toEqual({ status: 'error' });
    access.getOperatorDataClient.mockResolvedValue({ from: () => { throw new Error('boom'); } });
    expect(await load()).toEqual({ status: 'error' });
  });
});
