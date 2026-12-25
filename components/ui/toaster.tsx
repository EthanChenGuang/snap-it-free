'use client';

import { useEffect, useState } from 'react';
import { Toast, ToastProvider, ToastTitle, ToastViewport } from '@/components/ui/toast';

type ToastMessage = {
  title: string;
  testId?: string;
  durationMs?: number;
};
type ToastItem = ToastMessage & { id: string };

const TOAST_MS = 2500;
/** For a sentence that has to be read. */
export const LONG_TOAST_MS = 6000;

let dispatchToast: ((message: ToastMessage) => void) | null = null;
const queued: ToastMessage[] = [];

export function toast(title: string, testId?: string, durationMs?: number) {
  const message = { title, testId, durationMs };
  if (dispatchToast) dispatchToast(message);
  else queued.push(message);
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    dispatchToast = (message) => {
      const id = crypto.randomUUID();
      setItems((prev) => [...prev, { ...message, id }]);
    };
    queued.splice(0).forEach(dispatchToast);
    return () => {
      dispatchToast = null;
    };
  }, []);

  const dismiss = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <ToastProvider swipeDirection="up" duration={TOAST_MS}>
      {items.map((item) => (
        <Toast key={item.id} open duration={item.durationMs} onOpenChange={(open) => !open && dismiss(item.id)}>
          <ToastTitle data-testid={item.testId}>{item.title}</ToastTitle>
        </Toast>
      ))}
      <ToastViewport />
    </ToastProvider>
  );
}
