'use client';

import { Icon } from '@/components/icons/Icon';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { onboardingFunnelMessages as copy } from '@/components/admin/admin-messages';
import { adminRoutes } from '@/lib/admin/dashboard-links';
// Types only: the report itself reads with the service key and must stay on the server.
import type { FlaggedDay, FunnelReport, FunnelReportResult, FunnelStepReport, ShownCount } from '@/lib/admin/onboarding-funnel';
import { funnelHref, type FunnelQuery } from '@/lib/admin/onboarding-funnel-query';
import { cn } from '@/lib/utils';

const PANEL = 'billing-panel !p-4 md:!p-6';
const WARNING = 'rounded-xl border border-[var(--funnel-warn-line)] bg-[var(--funnel-warn-bg)] p-4 text-[var(--funnel-warn-text)]';
const MUTED = 'text-[var(--funnel-muted)]';

const number = (value: number) => value.toLocaleString('en-US');

function count(value: ShownCount | null): string {
  if (!value) return copy.unknown;
  return value.kind === 'exact' ? copy.times(number(value.value)) : copy.few;
}

/** 2026-12-09 → 12月9日 */
function dayLabel(day: string): string {
  const [, month, date] = day.split('-').map(Number);
  return `${month}月${date}日`;
}

/** Share of the starts, in percent. A count of 1 to 9 is drawn as 10, so that its bar does not show it. */
function barWidth(reached: ShownCount, starts: ShownCount): number {
  if (starts.kind !== 'exact' || starts.value === 0) return 0;
  return Math.min(100, (100 * (reached.kind === 'exact' ? reached.value : 10)) / starts.value);
}

function Segmented<T extends string | number>({
  label, options, value, onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl border border-[var(--funnel-line)] bg-[var(--funnel-soft)] p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => option.value !== value && onChange(option.value)}
          className={cn(
            'min-h-11 flex-1 rounded-lg px-4 text-[14px] font-medium transition-colors md:flex-none',
            option.value === value ? 'bg-[var(--funnel-active)] text-[var(--funnel-on-active)]' : MUTED,
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function StatusCard({ title, body }: { title: string; body: string }) {
  return (
    <section className={cn(PANEL, 'flex flex-col items-center !py-10 text-center')}>
      <Icon name="conversion_path" className={cn('text-[24px]', MUTED)} aria-hidden />
      <h2 className="mt-2 text-[16px] font-semibold">{title}</h2>
      <p className={cn('mt-1 max-w-sm text-pretty text-[14px] leading-normal', MUTED)}>{body}</p>
    </section>
  );
}

function FlaggedDays({ report, onToggle }: { report: FunnelReport; onToggle: (day: string) => void }) {
  if (report.flaggedDays.length === 0) return null;
  const leftOut = report.flaggedDays.filter((flag) => !flag.included).length;
  const reason = (flag: FlaggedDay) =>
    flag.reasons
      .map((kind) => (kind === 'cap' ? copy.reasonCap : copy.reasonJump(count(flag.starts), count(flag.medianBefore))))
      .join('；');
  return (
    <section className={WARNING} data-testid="funnel-flagged-days">
      <h2 className="text-[15px] font-semibold">{leftOut > 0 ? copy.daysLeftOut(leftOut) : copy.daysAllIncluded}</h2>
      <ul className="mt-1 divide-y divide-[var(--funnel-warn-line)]">
        {report.flaggedDays.map((flag) => (
          <li key={flag.day} className="flex items-center justify-between gap-4 py-2 last:pb-0">
            <div className="min-w-0">
              <p className="text-[14px] font-medium">{dayLabel(flag.day)}</p>
              <p className="text-[13px] leading-normal">{reason(flag)}</p>
              {flag.day < report.from ? <p className="text-[13px] leading-normal">{copy.outsidePeriod}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => onToggle(flag.day)}
              aria-label={`${flag.included ? copy.exclude : copy.include} ${dayLabel(flag.day)}`}
              className="dashboard-metric-action funnel-warn-action min-h-11 min-w-13 shrink-0 !text-[14px]"
            >
              {flag.included ? copy.exclude : copy.include}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The target looks at 56 days of its own, so its precision is not that of the steps below. */
function Target({ report }: { report: FunnelReport }) {
  const { target } = report;
  const account = report.steps.find((step) => step.step === target.step);
  return (
    <div className={cn('space-y-1 rounded-lg bg-[var(--funnel-soft)] px-3 py-2.5 text-[13px] leading-normal', MUTED)}>
      <p>
        {copy.target(target.version, count(target.reached), target.needed)}
        <strong className="font-semibold text-[var(--funnel-text)]">
          {target.met ? copy.targetMet : target.timeUp ? copy.targetTimeUp(target.marginPoints) : copy.targetNotMet}
        </strong>
      </p>
      {report.empty ? null : <p>{copy.periodMargin(account?.marginPoints ?? null)}</p>}
    </div>
  );
}

function Summary({ report }: { report: FunnelReport }) {
  const rows = [
    [copy.countedDays, copy.days(report.daysWithCounts)],
    [copy.starts, count(report.starts)],
    ...report.ends.map(({ end, runs }) => [copy.ends[end], count(runs)]),
  ];
  return (
    <section className={PANEL} data-testid="funnel-summary">
      <h2 className="billing-panel-title">{copy.summaryTitle}</h2>
      <dl className="mt-2 divide-y divide-[var(--funnel-line)]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2.5">
            <dt className={cn('text-[14px]', MUTED)}>{label}</dt>
            <dd className="shrink-0 text-[15px] font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2">
        <Target report={report} />
      </div>
    </section>
  );
}

function StepRow({ step, index, starts, guest }: {
  step: FunnelStepReport;
  index: number;
  starts: ShownCount;
  /** Only at the account step of the free flow. */
  guest: ShownCount | undefined;
}) {
  // "Not now" has its own number, so it is taken out of "went on". A hidden one is not known here and stays in.
  let wentOn = step.wentOn;
  let withGuests = guest !== undefined;
  if (guest?.kind === 'exact' && wentOn?.kind === 'exact') {
    withGuests = false;
    const rest = wentOn.value - guest.value;
    wentOn = rest > 0 && rest < 10 ? { kind: 'few' } : { kind: 'exact', value: rest };
  }
  return (
    <li className="flex gap-2 py-3.5 last:pb-0" data-step={step.step}>
      <span className={cn('w-5 shrink-0 text-right text-[15px]', MUTED)} aria-hidden>
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3 text-[15px]">
          <h3 className="font-semibold">{copy.steps[step.step]}</h3>
          <p className="shrink-0 text-[14px]">
            {copy.reached} <strong className="font-semibold">{count(step.reached)}</strong>
          </p>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--funnel-track)]" aria-hidden>
          <div className="h-full rounded-full bg-[var(--funnel-active)]" style={{ width: `${barWidth(step.reached, starts)}%` }} />
        </div>
        <p className={cn('mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]', MUTED)}>
          <span>
            {copy.left} <strong className="font-semibold text-[var(--funnel-text)]">{count(step.left)}</strong>
            {step.leftPercent !== null && step.marginPoints !== null ? copy.percent(step.leftPercent, step.marginPoints) : null}
          </span>
          {wentOn ? (
            <span>
              {copy.wentOn} {count(wentOn)}
              {withGuests ? copy.wentOnWithGuests : null}
            </span>
          ) : null}
          {guest ? (
            <span className="basis-full md:basis-auto">
              {copy.guest} {count(guest)}
            </span>
          ) : null}
        </p>
      </div>
    </li>
  );
}

function Report({ report, onToggle }: { report: FunnelReport; onToggle: (day: string) => void }) {
  const guest = report.ends.find(({ end }) => end === 'finished_guest')?.runs;
  const unchecked = report.jumpCheck.uncheckedDays.filter((day) => day >= report.from).length;
  return (
    <>
      {report.steps.filter((step) => step.moreOutThanIn).map((step) => (
        <p key={step.step} role="alert" className={cn(WARNING, 'text-[14px] leading-normal')}>
          {copy.moreOutThanIn(copy.steps[step.step])}
        </p>
      ))}
      <FlaggedDays report={report} onToggle={onToggle} />
      <Summary report={report} />
      <section className={PANEL}>
        <h2 className="billing-panel-title">{copy.stepsTitle}</h2>
        <p className={cn('mt-1 text-[13px] leading-normal', MUTED)}>{copy.stepsUnit}</p>
        <ol className="mt-1 divide-y divide-[var(--funnel-line)]">
          {report.steps.map((step, index) => (
            <StepRow key={step.step} step={step} index={index} starts={report.starts} guest={step.step === 'account' ? guest : undefined} />
          ))}
        </ol>
      </section>
      <section className={PANEL}>
        <h2 className="billing-panel-title">{copy.limitsTitle}</h2>
        <ul className={cn('mt-3 list-disc space-y-2 pl-5 text-[14px] leading-normal', MUTED)}>
          {copy.limits.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
          {unchecked > 0 ? <li>{copy.uncheckedDays(unchecked)}</li> : null}
        </ul>
      </section>
    </>
  );
}

function EmptyReport({ report, onToggle }: { report: FunnelReport; onToggle: (day: string) => void }) {
  const { startedOn } = report.target;
  // Counting that began today has no full day to show yet.
  if (startedOn === null || startedOn > report.to) return <StatusCard title={copy.emptyTitle} body={copy.emptyBody} />;
  return (
    <>
      <FlaggedDays report={report} onToggle={onToggle} />
      <StatusCard title={copy.emptyPeriodTitle} body={copy.emptyPeriodBody} />
      <section className={PANEL}>
        <Target report={report} />
      </section>
    </>
  );
}

type OnboardingFunnelClientProps = {
  query: FunnelQuery;
  period: { from: string; to: string };
  /** Null while the first answer is on its way. */
  result: FunnelReportResult | null;
};

export function OnboardingFunnelClient({ query, period, result }: OnboardingFunnelClientProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  /** What was just chosen; shown until the answer for it is here. */
  const [chosen, setChosen] = useState(query);
  const shown = pending ? chosen : query;
  const changing = funnelHref(shown) !== funnelHref(query);
  const report = result?.status === 'ok' ? result.report : null;

  const show = (change: Partial<FunnelQuery>) => {
    const next = { ...shown, ...change };
    setChosen(next);
    startTransition(() => router.replace(funnelHref(next), { scroll: false }));
  };
  const retry = () => {
    setChosen(query);
    startTransition(() => router.refresh());
  };
  const toggleDay = (day: string) =>
    show({
      includeDays: shown.includeDays.includes(day) ? shown.includeDays.filter((other) => other !== day) : [...shown.includeDays, day],
    });

  const version = report?.version ?? shown.version;
  const versions = [...new Set([...(report?.versions ?? []), ...(version ? [version] : [])])].sort((a, b) => b - a);

  let body: React.ReactNode;
  if (!result || changing) {
    body = (
      <div role="status" aria-label={copy.loading} className="space-y-4">
        {['h-36', 'h-48', 'h-96'].map((height) => (
          <div key={height} className={cn('animate-pulse rounded-2xl bg-[var(--funnel-track)]', height)} />
        ))}
      </div>
    );
  } else if (result.status === 'ok') {
    body = result.report.empty ? (
      <EmptyReport report={result.report} onToggle={toggleDay} />
    ) : (
      <Report report={result.report} onToggle={toggleDay} />
    );
  } else if (result.status === 'not_ready') {
    body = <StatusCard title={copy.notReadyTitle} body={copy.notReadyBody} />;
  } else {
    const failed = result.status === 'error';
    body = (
      <section className={PANEL}>
        <p role="alert" className="text-[14px] text-[var(--funnel-error)]">
          {failed ? copy.loadError : copy.forbidden}
        </p>
        {failed ? (
          <button
            type="button"
            disabled={pending}
            onClick={retry}
            className="dashboard-metric-action mt-3 min-h-11 !text-[14px]"
          >
            {copy.retry}
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <div className="billing-console funnel-page">
      <header className="dashboard-page-header flex items-end justify-between gap-4">
        <div>
          <h1 className="dashboard-page-title">{copy.title}</h1>
          <p className="dashboard-page-subtitle">{copy.subtitle}</p>
        </div>
        <Link href={adminRoutes.dashboard} className="dashboard-metric-link shrink-0">
          {copy.back}
        </Link>
      </header>

      <div className="flex flex-col gap-2 md:flex-row md:gap-3">
        <Segmented
          label={copy.periodLabel}
          options={([7, 28] as const).map((days) => ({ value: days, label: copy.period(days) }))}
          value={shown.days}
          onChange={(days) => show({ days })}
        />
        <Segmented
          label={copy.modeLabel}
          options={(['free', 'paid'] as const).map((mode) => ({ value: mode, label: copy.modes[mode] }))}
          value={shown.mode}
          // Each mode has versions of its own.
          onChange={(mode) => show({ mode, version: undefined })}
        />
      </div>

      <div className={cn('mb-4 mt-3 flex flex-wrap items-center gap-x-1 text-[13px]', MUTED)}>
        {/* These are the dates of the numbers shown before, not of the ones on their way. */}
        <span className={cn(changing && 'invisible')}>{copy.range(dayLabel(period.from), dayLabel(period.to))}</span>
        {versions.length > 1 ? (
          <select
            aria-label={copy.versionLabel}
            value={version}
            onChange={(event) => show({ version: Number(event.target.value) })}
            className="min-h-11 rounded-lg border border-[var(--funnel-line)] bg-[var(--funnel-soft)] px-3 text-[14px] text-[var(--funnel-text)]"
          >
            {versions.map((option) => (
              <option key={option} value={option}>
                {copy.version(option)}
              </option>
            ))}
          </select>
        ) : version ? (
          <span>· {copy.version(version)}</span>
        ) : null}
      </div>

      <div className="space-y-4">{body}</div>
    </div>
  );
}
