import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, cleanup, click, render } from '@/components/test/render';
import { buildFunnelReport, FUNNEL_DAILY_CAP, type FunnelDailyRow, type FunnelReportResult } from '@/lib/admin/onboarding-funnel';
import { parseFunnelQuery } from '@/lib/admin/onboarding-funnel-query';
import { FUNNEL_ENDS, FUNNEL_STEPS } from '@/lib/analytics/onboarding-funnel';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/admin/operator-access', () => ({ getOperatorDataClient: vi.fn() }));

import { adminNavItems, onboardingFunnelMessages as copy } from './admin-messages';
import { OnboardingFunnelClient } from './OnboardingFunnelClient';

const NOW = new Date('2026-12-24T10:00:00Z');
const DAY = '2026-12-23';
type Move = [from: string, to: string, runs: number];
const rowsOn = (day: string, moves: Move[], mode: 'free' | 'paid' = 'free', version = 1): FunnelDailyRow[] =>
  moves.map(([from_step, to_step, runs]) => ({ day, flow_version: version, mode, from_step, to_step, runs }));

/** Nobody leaves but 100 at the start, 60 at account and 20 at alerts. */
const FREE: Move[] = [
  ['start', 'hook', 1300], ['hook', 'preview', 1200], ['preview', 'account', 1200],
  ['account', 'alerts', 800], ['account', 'finished', 200], ['account', 'finished_guest', 140], ['alerts', 'finished', 780],
];

async function show(result: FunnelReportResult | null, params: Record<string, string> = {}) {
  const container = await render(
    <OnboardingFunnelClient query={parseFunnelQuery(params)} period={{ from: '2026-11-26', to: DAY }} result={result} />, 'zh',
  );
  return { container, text: () => container.textContent ?? '', row: (step: string) => container.querySelector(`[data-step="${step}"]`)?.textContent ?? '' };
}
const showRows = (rows: FunnelDailyRow[], params: Record<string, string> = {}, startedOn: string | null = DAY) => {
  const { includeDays, ...query } = parseFunnelQuery(params);
  return show({ status: 'ok', report: buildFunnelReport(rows, { now: NOW, ...query, includeDays }, startedOn) }, params);
};

beforeEach(() => {
  router.replace.mockReset();
  router.refresh.mockReset();
});
afterEach(cleanup);

describe('the numbers', () => {
  it('shows reached, left with its margin, and went on', async () => {
    const page = await showRows(rowsOn(DAY, FREE));
    expect(page.row('hook')).toContain('到达 1,300 次');
    expect(page.row('hook')).toContain('离开 100 次（8%，±3）');
    expect(page.row('hook')).toContain('继续 1,200 次');
    expect(page.text()).toContain('走完引导980 次');
    expect(page.text()).toContain('有数据且已计入的日子1 天');
    expect(page.text()).not.toContain('示例');
  });

  it('keeps "not now" apart from leaving and from going on', async () => {
    const page = await showRows(rowsOn(DAY, FREE));
    expect(page.row('account')).toContain('离开 60 次');
    expect(page.row('account')).toContain('继续 1,000 次');
    expect(page.row('account')).toContain('选「稍后再说」 140 次');
    expect(page.row('alerts')).not.toContain('稍后再说');
  });

  it('shows a small number neither directly nor in the width of a bar, and promises no more than that', async () => {
    const page = await showRows([...rowsOn(DAY, FREE), ...rowsOn(DAY, [['hook', 'how', 3]])]);
    expect(page.row('how')).toContain('到达 少于 10 次');
    const width = page.container.querySelector<HTMLElement>('[data-step="how"] [style]')!.style.width;
    expect(parseFloat(width)).toBeCloseTo((100 * 10) / 1300, 1);
    expect(page.text()).toContain('有些小数字仍可能从其他数字推算出来');
  });

  it('hides a small rest of "went on" beside "not now"', async () => {
    const page = await showRows(rowsOn(DAY, [
      ['start', 'hook', 200], ['hook', 'preview', 200], ['preview', 'account', 200], ['account', 'finished_guest', 100], ['account', 'finished', 7],
    ]));
    expect(page.row('account')).toContain('继续 少于 10 次');
  });

  it('adds "not now" to "went on" and says so when it is hidden itself', async () => {
    const page = await showRows(rowsOn(DAY, FREE.map(([from, to, runs]) => [from, to, to === 'finished_guest' ? 4 : runs])));
    expect(page.row('account')).toContain('继续 1,004 次（含「稍后再说」）');
    expect(page.row('account')).toContain('选「稍后再说」 少于 10 次');
  });

  it('warns when more runs leave a step than reach it', async () => {
    const page = await showRows(rowsOn(DAY, [...FREE, ['alerts', 'finished', 100]]));
    expect(page.container.querySelector('[role="alert"]')?.textContent).toBe(copy.moreOutThanIn('提醒'));
    expect(page.row('alerts')).toContain('离开 —');
  });

  it('shows the paid flow with the paywall and its own ends', async () => {
    const page = await showRows(
      rowsOn(DAY, [['start', 'hook', 200], ['hook', 'paywall', 200], ['paywall', 'paywall_closed', 90], ['paywall', 'checkout', 60], ['paywall', 'already_subscribed', 20]], 'paid'),
      { mode: 'paid' },
    );
    expect(page.row('paywall')).toContain('离开 120 次');
    expect(page.text()).toContain('去了付款页（不等于已付款）60 次');
    expect(page.text()).not.toContain('走完引导');
  });

  it('names every step and every end', () => {
    expect(Object.keys(copy.steps)).toEqual([...FUNNEL_STEPS]);
    expect(Object.keys(copy.ends).sort()).toEqual([...FUNNEL_ENDS].sort());
  });

  it('never calls the runs people', async () => {
    const { text } = await showRows(rowsOn(DAY, FREE));
    expect(text()).not.toMatch(/\d人/);
  });
});

describe('the target', () => {
  const account = (runs: number): Move[] => [['start', 'hook', runs], ['hook', 'preview', runs], ['preview', 'account', runs]];
  it.each([
    [450, DAY, '已达到，这 56 天合计的误差约 ±5 个百分点或更小。'],
    [450, '2026-01-01', '已达到，这 56 天合计的误差约 ±5 个百分点或更小。'],
    [399, DAY, '还不够，先不要下结论。'],
    [399, '2026-01-01', '已满 56 天，可以按现有次数判断，这 56 天合计的误差约 ±5 个百分点。'],
    [100, '2026-01-01', '已满 56 天，可以按现有次数判断，这 56 天合计的误差约 ±10 个百分点。'],
    [99, '2026-01-01', '已满 56 天，但不足 100 次，不能下结论。'],
  ])('at %i runs, counted since %s', async (runs, startedOn, sentence) => {
    const page = await showRows(rowsOn(DAY, account(runs)), {}, startedOn);
    expect(page.text()).toContain(`最近 56 天（流程版本 1）到达「账号」${runs} 次，目标 400 次。${sentence}`);
  });

  it('gives the margin of the period shown separately', async () => {
    const rows = [...rowsOn('2026-11-10', account(224)), ...rowsOn(DAY, account(224))];
    const page = await showRows(rows);
    expect(page.text()).toContain('到达「账号」448 次');
    expect(page.text()).toContain('下面所选时间范围内，「账号」这一步的误差约 ±7 个百分点。');
    const small = await showRows([...rowsOn('2026-11-10', account(400)), ...rowsOn(DAY, account(99))]);
    expect(small.text()).toContain('下面所选时间范围内，到达「账号」不足 100 次，没有百分比。');
  });
});

describe('days left out', () => {
  const quiet = Array.from({ length: 14 }, (_, i) => rowsOn(`2026-12-${String(9 + i).padStart(2, '0')}`, [['start', 'hook', 41]])).flat();
  const rows = [...quiet, ...rowsOn(DAY, [['start', 'hook', 214]]), ...rowsOn('2026-11-01', [['how', 'weekly', FUNNEL_DAILY_CAP]])];

  it('names each day and why, and includes it on request', async () => {
    const page = await showRows(rows);
    expect(page.text()).toContain('有 2 天没有计入');
    expect(page.text()).toContain('开始 214 次，超过前 14 天中位数（41 次）的 3 倍');
    expect(page.text()).toContain(`11月1日${copy.reasonCap}${copy.outsidePeriod}`);
    expect(page.text()).toContain('有数据且已计入的日子14 天');
    await click(page.container.querySelector('[aria-label="计入 12月23日"]'));
    expect(router.replace).toHaveBeenCalledWith('/admin/onboarding?include=2026-12-23', { scroll: false });
  });

  it('can leave it out again', async () => {
    const page = await showRows(rows, { include: '2026-12-23' });
    expect(page.text()).toContain('有 1 天没有计入');
    expect(page.text()).toContain('有数据且已计入的日子15 天');
    await click(page.container.querySelector('[aria-label="排除 12月23日"]'));
    expect(router.replace).toHaveBeenCalledWith('/admin/onboarding', { scroll: false });
  });

  it('states the cap that the report uses', () => {
    expect(copy.reasonCap).toContain(FUNNEL_DAILY_CAP.toLocaleString('en-US'));
  });
});

describe('without numbers', () => {
  it('says in plain words that counting is not switched on', async () => {
    const page = await show({ status: 'not_ready' });
    expect(page.text()).toContain(copy.notReadyTitle);
    expect(page.container.querySelector('[role="alert"]')).toBeNull();
    expect(page.text()).not.toMatch(/0 次/);
  });

  it('says that there is no data yet', async () => {
    expect((await showRows([], {}, null)).text()).toContain(copy.emptyTitle);
  });

  it('tells no data in this period from no data at all, and keeps the target', async () => {
    const old = '2026-11-04';
    const rows = rowsOn(old, [['start', 'hook', 300], ['hook', 'preview', 300], ['preview', 'account', 300]]);
    const page = await showRows(rows, {}, old);
    expect(page.text()).toContain('这段时间没有数据');
    expect(page.text()).not.toContain('还没有数据');
    expect(page.text()).toContain('到达「账号」300 次');
    // A day left out of the target can still be counted there.
    const flagged = await showRows([...rows, ...rowsOn(old, [['how', 'weekly', FUNNEL_DAILY_CAP]])], {}, old);
    expect(flagged.text()).toContain('这段时间没有数据');
    expect(flagged.container.querySelector('[aria-label="计入 11月4日"]')).not.toBeNull();
    // Today is not a full day yet: nothing can be shown, and nothing was there before.
    expect((await showRows([], {}, '2026-12-24')).text()).toContain('还没有数据');
  });

  it('says how many days of the period could not be checked for a jump', async () => {
    const rows = ['2026-11-10', '2026-12-10', '2026-12-20', DAY].flatMap((day) => rowsOn(day, [['start', 'hook', 20]]));
    expect((await showRows(rows)).text()).toContain('有 3 天之前的数据太少');
  });

  it('offers to try again after a failure, and not to people without access', async () => {
    const failed = await show({ status: 'error' });
    await click(byText(failed.container, 'button', copy.retry));
    expect(router.refresh).toHaveBeenCalledOnce();
    const refused = await show({ status: 'forbidden' });
    expect(refused.text()).toContain(copy.forbidden);
    expect(byText(refused.container, 'button', copy.retry)).toBeNull();
  });

  it('shows the chosen view while loading', async () => {
    const page = await show(null, { days: '7' });
    expect(page.container.querySelector('[role="status"]')).not.toBeNull();
    expect(byText(page.container, '[aria-pressed="true"]', '最近 7 天')).not.toBeNull();
  });
});

describe('controls', () => {
  it('changes period and mode, and forgets the version of the other mode', async () => {
    const page = await showRows([...rowsOn(DAY, FREE), ...rowsOn(DAY, FREE, 'free', 2)], { version: '1' });
    await click(byText(page.container, 'button', '最近 7 天'));
    expect(router.replace).toHaveBeenLastCalledWith('/admin/onboarding?days=7&version=1', { scroll: false });
    await click(byText(page.container, 'button', '付费引导'));
    expect(router.replace).toHaveBeenLastCalledWith('/admin/onboarding?mode=paid', { scroll: false });
  });

  it('hides the old dates and numbers until the new ones are here', async () => {
    let arrived = () => {};
    router.replace.mockReturnValue(new Promise<void>((resolve) => (arrived = resolve)));
    const page = await showRows(rowsOn(DAY, FREE));
    const dates = byText(page.container, 'span', '11月26日 – 12月23日（罗马时间）')!;
    expect(dates.className).not.toContain('invisible');
    await click(byText(page.container, 'button', '最近 7 天'));
    expect(dates.className).toContain('invisible');
    expect(page.container.querySelector('[role="status"]')).not.toBeNull();
    expect(page.row('hook')).toBe('');
    await act(async () => arrived());
    expect(dates.className).not.toContain('invisible');
  });

  it('offers the versions only when there are several', async () => {
    expect((await showRows(rowsOn(DAY, FREE))).container.querySelector('select')).toBeNull();
    const { container } = await showRows([...rowsOn(DAY, FREE), ...rowsOn(DAY, FREE, 'free', 2)]);
    const select = container.querySelector('select')!;
    expect(Array.from(select.options, (option) => option.value)).toEqual(['2', '1']);
    await act(async () => {
      select.value = '1';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(router.replace).toHaveBeenLastCalledWith('/admin/onboarding?version=1', { scroll: false });
  });

  it('is in the admin navigation', () => {
    expect(adminNavItems.slice(2, 4)).toMatchObject([{ key: 'billing' }, { key: 'onboarding', href: '/admin/onboarding' }]);
  });
});

it('imports only types from the report, which reads with the service key', () => {
  const source = readFileSync(path.join(__dirname, 'OnboardingFunnelClient.tsx'), 'utf8');
  expect(source).toMatch(/import type \{[^}]*\} from '@\/lib\/admin\/onboarding-funnel';/);
  expect(source).not.toMatch(/import \{[^}]*\} from '@\/lib\/admin\/onboarding-funnel';/);
});
