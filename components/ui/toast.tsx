'use client';

import * as React from 'react';
import * as ToastPrimitives from '@radix-ui/react-toast';
import { cn } from '@/lib/utils';

const ToastProvider = ToastPrimitives.Provider;

const ToastViewport = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Viewport>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Viewport
    ref={ref}
    className={cn(
      // Above the introduction (z-[150] in OverlayShell), whose errors it shows. Taps beside a toast reach the page.
      'pointer-events-none fixed bottom-20 left-1/2 z-[160] flex w-full max-w-[420px] -translate-x-1/2 flex-col gap-space-sm p-gutter',
      // While that is open: below its header (4rem; 4px more for the border of the card on wide screens). Its buttons are at the bottom.
      '[body:has([data-overlay-shell])_&]:bottom-auto [body:has([data-overlay-shell])_&]:pt-0',
      '[body:has([data-overlay-shell])_&]:top-[calc(env(safe-area-inset-top,0px)+4rem)] sm:[body:has([data-overlay-shell])_&]:top-[calc(max(var(--spacing-space-lg),(100dvh-820px)/2)+4.25rem)]',
      className,
    )}
    {...props}
  />
));
ToastViewport.displayName = ToastPrimitives.Viewport.displayName;

const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Root
    ref={ref}
    className={cn(
      'pointer-events-auto flex w-full items-center justify-between gap-space-sm rounded border border-outline-variant bg-surface px-space-md py-space-sm text-label-sm text-on-surface shadow-none',
      'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
      className,
    )}
    {...props}
  />
));
Toast.displayName = ToastPrimitives.Root.displayName;

const ToastTitle = React.forwardRef<
  React.ElementRef<typeof ToastPrimitives.Title>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Title
    ref={ref}
    className={cn('text-label-sm font-medium text-on-surface', className)}
    {...props}
  />
));
ToastTitle.displayName = ToastPrimitives.Title.displayName;

export { ToastProvider, ToastViewport, Toast, ToastTitle };
