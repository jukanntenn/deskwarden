import { cn } from '../../lib/utils';

interface ProgressProps {
  /** 0..1 */
  value: number;
  className?: string;
}

export function Progress({ value, className }: ProgressProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div
      className={cn(
        'h-2 w-full overflow-hidden rounded-full bg-[var(--color-secondary)]',
        className
      )}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full bg-[var(--color-primary)] transition-[width] duration-200"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
