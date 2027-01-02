import type { ReactNode } from 'react';

import { cn } from '../../lib/utils';

interface FieldProps {
  label: string;
  htmlFor?: string;
  /** Inline validation message (rendered instead of `hint` when present). */
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}

/** Label + control + message stack used by every form in the app. */
export function Field({ label, htmlFor, error, hint, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-foreground text-[13px] leading-none font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p
          id={htmlFor ? `${htmlFor}-error` : undefined}
          role="alert"
          className="text-destructive text-xs leading-snug"
        >
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs leading-snug">{hint}</p>
      ) : null}
    </div>
  );
}
