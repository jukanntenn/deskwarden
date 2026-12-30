import { forwardRef, type InputHTMLAttributes } from 'react';

import { cn } from '../../lib/utils';

export type InputProps = InputHTMLAttributes<HTMLInputElement>;

/** Themed text input with invalid + focus states (spec 10 §3.3). */
export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'border-input bg-card text-foreground placeholder:text-muted-foreground/80 hover:border-muted-foreground/45 focus-visible:border-ring focus-visible:ring-ring/25 aria-invalid:border-destructive aria-invalid:ring-destructive/20 flex h-10 w-full rounded-[calc(var(--radius)-2px)] border px-3 py-2 text-sm shadow-xs transition-[border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';
