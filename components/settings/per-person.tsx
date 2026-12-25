'use client';

import type { ComponentType } from 'react';
import type { User } from '@supabase/supabase-js';
import { useAuthSession } from '@/lib/auth/useAuthSession';

export type Person = { user: User | null; loading: boolean };

/**
 * For a section that keeps something of the signed-in person. Signing out and in again happens without leaving the
 * page: the section starts anew for the next person, and answers to the previous one reach nothing on screen.
 */
export function perPerson<Props extends object>(Section: ComponentType<Props & { person: Person }>) {
  return function PerPersonSection(props: Props) {
    const { user, loading } = useAuthSession();
    return <Section key={user?.id ?? 'visitor'} {...props} person={{ user, loading }} />;
  };
}
