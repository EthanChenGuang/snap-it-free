'use client';

import { useEffect } from 'react';
import { removeRetiredKeys } from '@/lib/settings/retired-keys';

export function RetiredStorageCleanup() {
  useEffect(removeRetiredKeys, []);
  return null;
}
