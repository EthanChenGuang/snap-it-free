import { Suspense } from 'react';
import { OnboardingFunnelClient } from '@/components/admin/OnboardingFunnelClient';
import { funnelWindow, loadFunnelReport } from '@/lib/admin/onboarding-funnel';
import { parseFunnelQuery, type FunnelQuery } from '@/lib/admin/onboarding-funnel-query';
import './onboarding.css';

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Period = { from: string; to: string };

/** `loadFunnelReport` checks that the visitor is an operator and never throws. */
async function FunnelContent({ query, period, now }: { query: FunnelQuery; period: Period; now: Date }) {
  return <OnboardingFunnelClient query={query} period={period} result={await loadFunnelReport({ ...query, now })} />;
}

export default async function AdminOnboardingPage({ searchParams }: PageProps) {
  const query = parseFunnelQuery(await searchParams);
  const now = new Date();
  const { from, to } = funnelWindow(now, query.days);
  const period = { from, to };
  return (
    <Suspense fallback={<OnboardingFunnelClient query={query} period={period} result={null} />}>
      <FunnelContent query={query} period={period} now={now} />
    </Suspense>
  );
}
