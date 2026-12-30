import { cn } from '../../lib/utils';

interface ProgressProps {
  /** Completion in the 0..1 range. */
  value: number;
  className?: string;
  barClassName?: string;
  'aria-label'?: string;
}

/** Determinate progress bar for the overlay's fill indicator. */
export function Progress({
  value,
  className,
  barClassName,
  'aria-label': ariaLabel,
}: ProgressProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      className={cn('bg-secondary h-1.5 w-full overflow-hidden rounded-full', className)}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn(
          'bg-primary h-full rounded-full transition-[width] duration-200 ease-out',
          barClassName
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
