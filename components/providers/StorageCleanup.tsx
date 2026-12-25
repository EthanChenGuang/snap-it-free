'use client';

import { useEffect } from 'react';
import { clearWhenDeletedInAnotherTab } from '@/lib/account/clear-tab-data';
import { removeRetiredKeys } from '@/lib/settings/retired-keys';

export function StorageCleanup() {
  useEffect(() => {
    removeRetiredKeys();
    return clearWhenDeletedInAnotherTab();
  }, []);
  return null;
}
