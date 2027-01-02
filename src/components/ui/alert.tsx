import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../../lib/utils';

const alertVariants = cva(
  'flex w-full items-start gap-2.5 rounded-[calc(var(--radius)-2px)] border px-3 py-2.5 text-sm leading-5',
  {
    variants: {
      variant: {
        default: 'border-border bg-muted/60 text-foreground',
        info: 'border-primary/25 bg-primary-soft text-primary-soft-foreground',
        destructive: 'border-destructive/25 bg-destructive-soft text-destructive-soft-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  }
);

export interface AlertProps
  extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

/** Inline status / error callout. Destructive alerts use `role="alert"`. */
export function Alert({ className, variant, ...props }: AlertProps) {
  return (
    <div
      role={variant === 'destructive' ? 'alert' : 'status'}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}
