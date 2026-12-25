'use client';

import type { IconName } from '@/lib/icons/names';
import { Icon } from '@/components/icons/Icon';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import {
  estimateFreeTierSafetyPercent,
  estimateMonthlyCloudSpend,
  formatHours,
  formatPlatformTokens,
  formatPlatformUsd,
  formatTraffic,
  type PlatformUsageSnapshot,
  type ProxyMetricSource,
} from '@/lib/admin/platform-usage';
import { formatQuotaBytes } from '@/lib/admin/quota-usage';
import { formatUtcTimestamp } from '@/lib/admin/format';
import { formatTokenCount, formatUsd } from '@/lib/admin/translation-cost';
import { BILLING_SECTION_IDS } from '@/lib/admin/dashboard-links';
import type { BillingServiceMeta, ServiceDashboardLink, ServicePlanTier } from '@/lib/admin/service-dashboard-links';
import { planTierLabel } from '@/lib/admin/service-dashboard-links';
import { cn } from '@/lib/utils';

const ANCHORS = [
  { id: BILLING_SECTION_IDS.supabase, label: 'Supabase' },
  { id: BILLING_SECTION_IDS.vercel, label: 'Vercel' },
  { id: BILLING_SECTION_IDS.flyio, label: 'Fly.io' },
  { id: BILLING_SECTION_IDS.llm, label: 'LLM 翻译' },
  { id: BILLING_SECTION_IDS.proxy, label: '代理' },
  { id: BILLING_SECTION_IDS.messages, label: '消息' },
] as const;

type BillingClientProps = {
  initialSnapshot: PlatformUsageSnapshot | null;
  initialError: string | null;
  serviceMeta: BillingServiceMeta;
};

function MetricRow({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="billing-metric-row">
      <span className="billing-metric-label">{label}</span>
      <span className="billing-metric-value">{value}</span>
    </div>
  );
}

function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const tone =
    percent >= 80 ? 'bg-[#ff3b30]' : percent >= 50 ? 'bg-[#ff9500]' : 'bg-[#34c759]';

  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-black/[0.06]"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div className={cn('h-full rounded-full transition-all', tone)} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

function ProviderStatusBadge({ active, inactiveReason }: { active: boolean; inactiveReason: string | null }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        active ? 'bg-[#34c759]/10 text-[#248a3d]' : 'bg-black/[0.04] text-[#86868b]',
      )}
    >
      {active ? '激活' : inactiveReason ?? '未启用'}
    </span>
  );
}

function formatRemainingTrafficGb(value: number | null): string {
  if (value == null) {
    return '—';
  }
  if (value >= 100) {
    return `${Math.round(value)} GB`;
  }
  return `${value.toFixed(2)} GB`;
}

function metricSourceLabel(source: ProxyMetricSource | null): string {
  if (source === 'provider_api') {
    return '实时';
  }
  if (source === 'env') {
    return '配置';
  }
  return '估算';
}

function MetricSourceBadge({ source }: { source: ProxyMetricSource | null }) {
  if (!source) {
    return null;
  }

  const label = metricSourceLabel(source);
  const isLive = source === 'provider_api';

  return (
    <span
      className={cn(
        'ml-1.5 inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-medium',
        isLive ? 'bg-[#34c759]/10 text-[#248a3d]' : 'bg-black/[0.04] text-[#86868b]',
      )}
    >
      {label}
    </span>
  );
}

function MetricRowWithSource({
  label,
  source,
  value,
}: {
  label: string;
  source: ProxyMetricSource | null;
  value: React.ReactNode;
}) {
  return (
    <MetricRow
      label={
        <span className="inline-flex items-center">
          {label}
          <MetricSourceBadge source={source} />
        </span>
      }
      value={value}
    />
  );
}
function PlanTierBadge({ tier }: { tier: ServicePlanTier }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        tier === 'free' ? 'bg-[#34c759]/10 text-[#248a3d]' : 'bg-black/[0.06] text-[#636366]',
      )}
    >
      {planTierLabel(tier)}
    </span>
  );
}

function ServiceDashboardLink({ link }: { link: ServiceDashboardLink }) {
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener noreferrer"
      className="dashboard-metric-link inline-flex items-center gap-1 text-[12px]"
    >
      {link.label}
      <Icon name="open_in_new" className="text-[14px]" aria-hidden />
    </a>
  );
}

function BillingPanel({
  id,
  title,
  subtitle,
  icon,
  iconTint,
  planTier,
  dashboardLink,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  icon: IconName;
  iconTint: string;
  planTier?: ServicePlanTier;
  dashboardLink?: ServiceDashboardLink | null;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="billing-panel scroll-mt-24">
      <header className="billing-panel-head">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="billing-panel-title">{title}</h2>
            {planTier ? <PlanTierBadge tier={planTier} /> : null}
          </div>
          <p className="billing-panel-subtitle">{subtitle}</p>
        </div>
        <span className="billing-panel-icon-wrap" style={{ background: iconTint }} aria-hidden>
          <Icon name={icon} className="text-[22px] text-[#1d1d1f]" />
        </span>
      </header>
      <div className="billing-panel-body">
        {children}
        {dashboardLink ? (
          <div className="mt-4 border-t border-black/[0.05] pt-3">
            <ServiceDashboardLink link={dashboardLink} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function HealthPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] tabular-nums',
        ok ? 'bg-[#34c759]/10 text-[#248a3d]' : 'bg-black/[0.04] text-[#86868b]',
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', ok ? 'bg-[#34c759]' : 'bg-[#aeaeb2]')} aria-hidden />
      {label}
    </span>
  );
}

export function BillingClient({ initialSnapshot, initialError, serviceMeta }: BillingClientProps) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/platform-usage');
      const payload = (await response.json()) as { snapshot?: PlatformUsageSnapshot; error?: string };
      if (!response.ok) {
        setError(payload.error ?? '加载失败');
        return;
      }
      setSnapshot(payload.snapshot ?? null);
    } catch {
      setError('加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (!snapshot && !loading && !error) {
    return (
      <div className="billing-console">
        <header className="dashboard-page-header">
          <h1 className="dashboard-page-title">平台费用</h1>
          <p className="dashboard-page-subtitle">Billing · Infrastructure Usage</p>
        </header>
        <button type="button" onClick={refresh} className="dashboard-metric-action">
          加载数据
        </button>
      </div>
    );
  }

  const totalSpend = snapshot ? estimateMonthlyCloudSpend(snapshot) : 0;
  const safetyPercent = snapshot ? estimateFreeTierSafetyPercent(snapshot) : 0;

  return (
    <div className="billing-console">
      <header className="dashboard-page-header">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="dashboard-page-title">平台费用</h1>
            <p className="dashboard-page-subtitle">Billing · Infrastructure Usage</p>
          </div>
          <Link href="/admin" className="dashboard-metric-link text-[13px]">
            ← 返回概览
          </Link>
        </div>
      </header>

      <section className="billing-summary-panel mb-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="billing-summary-label">本月云服务预估总支出</p>
            <p className="font-mono text-3xl font-bold tabular-nums text-[#1d1d1f]">
              {formatUsd(totalSpend)}
            </p>
            {snapshot ? (
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[#86868b]">
                快照 {formatUtcTimestamp(snapshot.capturedAt)}
              </p>
            ) : null}
          </div>
          <button type="button" onClick={refresh} disabled={loading} className="dashboard-metric-action">
            {loading ? '刷新中…' : '刷新数据'}
          </button>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-[#1d1d1f]">免费额度消耗安全度</span>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-[#636366]">
              {safetyPercent}%
            </span>
          </div>
          <ProgressBar percent={100 - safetyPercent} label={`额度消耗 ${100 - safetyPercent}%`} />
        </div>

        {error ? (
          <p className="mt-4 font-mono text-[12px] text-[#ff3b30]" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <nav className="billing-anchor-nav" aria-label="费用分区导航">
        {ANCHORS.map((anchor) => (
          <button
            key={anchor.id}
            type="button"
            onClick={() => scrollTo(anchor.id)}
            className="billing-anchor-btn"
          >
            {anchor.label}
          </button>
        ))}
      </nav>

      {snapshot ? (
        <div className="billing-panels space-y-6">
          <BillingPanel
            id={BILLING_SECTION_IDS.supabase}
            title="Supabase"
            subtitle="PostgreSQL · Storage · Auth · API"
            icon="database"
            iconTint="rgba(62, 207, 142, 0.12)"
            planTier={serviceMeta.supabase.planTier}
            dashboardLink={serviceMeta.supabase.dashboard}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3">
                <MetricRow
                  label="数据库容量"
                  value={
                    <span className="font-mono tabular-nums">
                      {formatQuotaBytes(snapshot.supabase.databaseBytes)} /{' '}
                      {formatQuotaBytes(snapshot.supabase.databaseLimitBytes)}
                    </span>
                  }
                />
                <ProgressBar
                  percent={snapshot.supabase.databasePercent}
                  label={`数据库 ${snapshot.supabase.databasePercent}%`}
                />
                <MetricRow
                  label="索引估算"
                  value={
                    <span className="font-mono tabular-nums">
                      {formatQuotaBytes(snapshot.supabase.indexBytesEstimate)}
                    </span>
                  }
                />
              </div>
              <div className="space-y-3">
                <MetricRow
                  label="Storage"
                  value={
                    <span className="font-mono tabular-nums">
                      {formatQuotaBytes(snapshot.supabase.storageBytes)} ·{' '}
                      {snapshot.supabase.storageObjectCount} 对象
                    </span>
                  }
                />
                <ProgressBar
                  percent={snapshot.supabase.storagePercent}
                  label={`Storage ${snapshot.supabase.storagePercent}%`}
                />
                <MetricRow
                  label="Egress 估算"
                  value={
                    <span className="font-mono tabular-nums">
                      {formatTraffic(snapshot.supabase.estimatedEgressBytes)}
                    </span>
                  }
                />
              </div>
            </div>
            <div className="mt-4 grid gap-3 border-t border-black/[0.05] pt-4 md:grid-cols-2">
              <MetricRow
                label="API 请求（本月估算）"
                value={
                  <span className="font-mono tabular-nums">
                    {snapshot.supabase.apiRequestsMonth.toLocaleString()}
                  </span>
                }
              />
              <MetricRow
                label="MAU 估算"
                value={
                  <span className="font-mono tabular-nums">
                    {snapshot.supabase.mauEstimate.toLocaleString()}
                  </span>
                }
              />
            </div>
            <p className="mt-3 text-[12px] text-[#86868b]">{snapshot.supabase.egressNote}</p>
          </BillingPanel>

          <BillingPanel
            id={BILLING_SECTION_IDS.vercel}
            title="Vercel"
            subtitle="Cron · Edge Network · Builds"
            icon="cloud"
            iconTint="rgba(0, 0, 0, 0.06)"
            planTier={serviceMeta.vercel.planTier}
            dashboardLink={serviceMeta.vercel.dashboard}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <MetricRow
                label="Bandwidth (Egress)"
                value={
                  <span className="font-mono tabular-nums">
                    {formatTraffic(snapshot.vercel.bandwidthBytes)}
                  </span>
                }
              />
              <MetricRow
                label="Edge Requests"
                value={
                  <span className="font-mono tabular-nums">
                    {snapshot.vercel.edgeRequests.toLocaleString()}
                  </span>
                }
              />
              <MetricRow
                label="Build 时长（估算）"
                value={
                  <span className="font-mono tabular-nums">{snapshot.vercel.buildMinutes} min</span>
                }
              />
              <MetricRow
                label="CDN 命中率"
                value={
                  <span className="font-mono tabular-nums">
                    {snapshot.vercel.cdnHitRatePercent != null
                      ? `${snapshot.vercel.cdnHitRatePercent}%`
                      : '—'}
                  </span>
                }
              />
            </div>
            <p className="mt-4 font-mono text-[13px] tabular-nums text-[#636366]">
              预估费用 {formatPlatformUsd(snapshot.vercel.estimatedCostUsd)} · Plan{' '}
              {snapshot.vercel.planLabel}
            </p>
          </BillingPanel>

          <BillingPanel
            id={BILLING_SECTION_IDS.flyio}
            title="Fly.io"
            subtitle="Scraper Worker · Cron Jobs"
            icon="flight_takeoff"
            iconTint="rgba(136, 89, 225, 0.1)"
            planTier={serviceMeta.flyio.planTier}
            dashboardLink={serviceMeta.flyio.dashboard}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <MetricRow
                label="Worker Instance Hours"
                value={
                  <span className="font-mono tabular-nums">
                    {formatHours(snapshot.flyio.instanceHours)}
                  </span>
                }
              />
              <MetricRow
                label="Cron Jobs 运行次数"
                value={
                  <span className="font-mono tabular-nums">
                    {snapshot.flyio.cronJobRuns.toLocaleString()}
                  </span>
                }
              />
              <MetricRow
                label="CPU 使用率（估算）"
                value={
                  <span className="font-mono tabular-nums">{snapshot.flyio.cpuUsagePercent}%</span>
                }
              />
              <MetricRow
                label="RAM 使用率（估算）"
                value={
                  <span className="font-mono tabular-nums">{snapshot.flyio.ramUsagePercent}%</span>
                }
              />
            </div>
            <div className="mt-4 space-y-2">
              <MetricRow
                label="OOM 事件"
                value={
                  <span
                    className={cn(
                      'font-mono tabular-nums',
                      snapshot.flyio.oomEvents > 0 ? 'text-[#ff3b30]' : 'text-[#248a3d]',
                    )}
                  >
                    {snapshot.flyio.oomEvents}
                  </span>
                }
              />
              <p className="font-mono text-[13px] tabular-nums text-[#636366]">
                预估费用 {formatPlatformUsd(snapshot.flyio.estimatedCostUsd)}
              </p>
            </div>
          </BillingPanel>

          <BillingPanel
            id={BILLING_SECTION_IDS.llm}
            title="LLM 翻译"
            subtitle={snapshot.translation.primaryModelLabel}
            icon="psychology"
            iconTint="rgba(88, 86, 214, 0.1)"
            planTier={serviceMeta.llm.planTier}
          >
            <div className="mb-4 flex flex-wrap items-baseline gap-4">
              <p className="font-mono text-2xl font-bold tabular-nums text-[#1d1d1f]">
                {formatPlatformUsd(snapshot.translation.monthTotalUsd)}
              </p>
              <p className="font-mono text-[13px] tabular-nums text-[#86868b]">
                Token {formatPlatformTokens(snapshot.translation.totalTokens)}
              </p>
            </div>
            {snapshot.translation.providerDetails.length > 0 ? (
              <ul className="space-y-3">
                {snapshot.translation.providerDetails.map((provider) => {
                  const providerDashboard =
                    provider.provider === 'openrouter'
                      ? serviceMeta.llm.openrouter
                      : provider.provider === 'gemini'
                        ? serviceMeta.llm.gemini
                        : null;

                  return (
                  <li
                    key={provider.provider}
                    className="rounded-lg border border-black/[0.05] bg-[#fafafa] p-3"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[#1d1d1f]">
                        {provider.label}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums text-[#636366]">
                        {formatPlatformUsd(provider.costUsd)} ({provider.percent}%)
                      </span>
                    </div>
                    <div className="grid gap-2 font-mono text-[11px] tabular-nums text-[#86868b] md:grid-cols-3">
                      <span>Input {formatTokenCount(provider.inputTokens)}</span>
                      <span>Output {formatTokenCount(provider.outputTokens)}</span>
                      <span>{provider.callCount.toLocaleString()} calls</span>
                    </div>
                    {providerDashboard ? (
                      <div className="mt-2">
                        <ServiceDashboardLink link={providerDashboard} />
                      </div>
                    ) : null}
                  </li>
                  );
                })}
              </ul>
            ) : (
              <div className="space-y-3">
                <p className="text-[13px] text-[#86868b]">暂无本月翻译用量记录。</p>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  <ServiceDashboardLink link={serviceMeta.llm.openrouter} />
                  <ServiceDashboardLink link={serviceMeta.llm.gemini} />
                </div>
              </div>
            )}
          </BillingPanel>

          <BillingPanel
            id={BILLING_SECTION_IDS.proxy}
            title="抓取代理"
            subtitle={snapshot.proxy.configured ? snapshot.proxy.maskedProxyHost ?? 'Proxy 已配置' : 'Proxy 未配置'}
            icon="swap_horiz"
            iconTint="rgba(255, 149, 0, 0.1)"
            planTier={snapshot.proxy.activeProviderId ? 'paid' : undefined}
          >
            <ul className="space-y-3">
              {snapshot.proxy.providers.map((provider) => (
                <li
                  key={provider.id}
                  className={cn(
                    'rounded-lg border p-3',
                    provider.active
                      ? 'border-black/[0.08] bg-[#fafafa]'
                      : 'border-black/[0.05] bg-white',
                  )}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#1d1d1f]">{provider.label}</span>
                        <ProviderStatusBadge
                          active={provider.active}
                          inactiveReason={provider.inactiveReason}
                        />
                      </div>
                      <p className="mt-0.5 text-[12px] text-[#86868b]">{provider.subtitle}</p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#86868b]">
                      ${provider.pricePerGbUsd.toFixed(2)}/GB
                    </span>
                  </div>

                  {provider.active ? (
                    <div className="space-y-3 border-t border-black/[0.05] pt-3">
                      <div className="grid gap-3 md:grid-cols-2">
                        <MetricRow
                          label="本月请求数"
                          value={
                            <span className="font-mono tabular-nums">
                              {snapshot.proxy.requestCount.toLocaleString()}
                            </span>
                          }
                        />
                        <MetricRowWithSource
                          label="本月流量"
                          source={snapshot.proxy.trafficSource}
                          value={
                            <span className="font-mono tabular-nums">
                              {formatTraffic(snapshot.proxy.trafficBytes)}
                            </span>
                          }
                        />
                        <MetricRowWithSource
                          label="本月费用"
                          source={snapshot.proxy.costSource}
                          value={
                            <span className="font-mono tabular-nums">
                              {formatPlatformUsd(snapshot.proxy.costUsd)}
                            </span>
                          }
                        />
                        <MetricRowWithSource
                          label="剩余流量"
                          source={snapshot.proxy.remainingTrafficSource}
                          value={
                            <span className="font-mono tabular-nums">
                              {formatRemainingTrafficGb(snapshot.proxy.remainingTrafficGb)}
                            </span>
                          }
                        />
                        {snapshot.proxy.balanceUsd != null ? (
                          <MetricRow
                            label="账户余额"
                            value={
                              <span className="font-mono tabular-nums">
                                {formatUsd(snapshot.proxy.balanceUsd)}
                              </span>
                            }
                          />
                        ) : null}
                        <MetricRow
                          label="Block Rate (7d)"
                          value={
                            <span className="font-mono tabular-nums">
                              {snapshot.proxy.blockRatePercent}% · {snapshot.proxy.blockedRunCount}/
                              {snapshot.proxy.totalRunCount}
                            </span>
                          }
                        />
                      </div>
                      {snapshot.proxy.remainingTrafficNote ? (
                        <p className="text-[11px] text-[#86868b]">{snapshot.proxy.remainingTrafficNote}</p>
                      ) : snapshot.proxy.remainingTrafficSource == null ? (
                        <p className="text-[11px] text-[#86868b]">
                          配置 DATAIMPULSE_API_LOGIN / DATAIMPULSE_API_PASSWORD 后可同步 DataImpulse 实时余额与剩余流量。
                        </p>
                      ) : null}
                      {snapshot.proxy.providerSyncedAt ? (
                        <p className="font-mono text-[10px] tabular-nums text-[#aeaeb2]">
                          Provider 同步 {formatUtcTimestamp(snapshot.proxy.providerSyncedAt)}
                        </p>
                      ) : null}
                      {snapshot.proxy.balanceError ? (
                        <p className="font-mono text-[11px] text-[#ff9500]">{snapshot.proxy.balanceError}</p>
                      ) : null}
                      {snapshot.proxy.activeDashboardUrl && snapshot.proxy.activeDashboardLabel ? (
                        <ServiceDashboardLink
                          link={{
                            href: snapshot.proxy.activeDashboardUrl,
                            label: snapshot.proxy.activeDashboardLabel,
                          }}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </BillingPanel>

          <BillingPanel
            id={BILLING_SECTION_IDS.messages}
            title="消息通知"
            subtitle="Telegram · Resend · Supabase 配额"
            icon="notifications"
            iconTint="rgba(52, 199, 89, 0.1)"
          >
            <div className="space-y-3">
              <p className="text-[13px] font-medium text-[#1d1d1f]">通知配额健康度</p>
              <div className="flex flex-wrap gap-2">
                <HealthPill
                  ok={snapshot.notifications.telegramConfigured}
                  label={
                    snapshot.notifications.telegramConfigured ? 'Telegram 就绪' : 'Telegram 未配置'
                  }
                />
                <HealthPill
                  ok={snapshot.notifications.resendConfigured}
                  label={
                    snapshot.notifications.resendConfigured ? 'Resend 就绪' : 'Resend 未配置'
                  }
                />
                <HealthPill ok={snapshot.notifications.quotaHealthy} label="Supabase 配额" />
              </div>
              <p className="font-mono text-[11px] tabular-nums text-[#86868b]">
                {snapshot.notifications.telegramTarget
                  ? `TG: ${snapshot.notifications.telegramTarget}`
                  : 'TG: —'}
                {' · '}
                {snapshot.notifications.resendTarget
                  ? `Mail: ${snapshot.notifications.resendTarget}`
                  : 'Mail: —'}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-black/[0.05] pt-3">
              {serviceMeta.messages.links.map((link) => (
                <ServiceDashboardLink key={link.href} link={link} />
              ))}
            </div>
          </BillingPanel>
        </div>
      ) : null}
    </div>
  );
}

export function BillingSkeleton() {
  return (
    <div className="billing-console">
      <div className="mb-6 h-14 animate-pulse rounded-xl bg-black/[0.04]" />
      <div className="mb-6 h-36 animate-pulse rounded-xl bg-black/[0.04]" />
      <div className="mb-6 h-12 animate-pulse rounded-xl bg-black/[0.04]" />
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="mb-6 h-56 animate-pulse rounded-xl bg-black/[0.04]" />
      ))}
    </div>
  );
}
