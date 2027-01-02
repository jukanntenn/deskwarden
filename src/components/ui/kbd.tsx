import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';

/** Keyboard key cap used in shortcut hints. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'border-border bg-muted text-muted-foreground inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[5px] border px-1.5 font-sans text-[11px] leading-none font-medium',
        className
      )}
    >
      {children}
    </kbd>
  );
}
