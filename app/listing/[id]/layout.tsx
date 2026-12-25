import type { ReactNode } from 'react';
import { MatchOpenedFromPush } from '@/components/detail/MatchOpenedFromPush';

export default async function ListingLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <>
      <MatchOpenedFromPush listingId={id} />
      {children}
    </>
  );
}
