import { Tooltip } from '@base-ui/react/tooltip';

import { cn } from '../../lib/utils';

interface TooltipProps {
  label: string;
  children: React.ReactNode;
  className?: string;
}

/** Tooltip backed by base-ui (spec 10 §3.3). */
export function TooltipLabel({ label, children, className }: TooltipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={() => <>{children}</>} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup
            className={cn(
              'rounded bg-[var(--color-card)] px-2 py-1 text-xs text-[var(--color-card-foreground)] shadow',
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
