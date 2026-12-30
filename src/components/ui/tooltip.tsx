import type { ReactNode } from 'react';
import { Tooltip } from '@base-ui/react/tooltip';

import { cn } from '../../lib/utils';

interface TooltipProps {
  label: string;
  children: ReactNode;
  className?: string;
}

/** Tooltip backed by base-ui (spec 10 §3.3). */
export function TooltipLabel({ label, children, className }: TooltipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={<span tabIndex={0} className="inline-flex" />}>
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} className="z-50">
          <Tooltip.Popup
            className={cn(
              'border-border bg-popover text-popover-foreground shadow-popover rounded-lg border px-2 py-1 text-xs',
              className
            )}
          >
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
