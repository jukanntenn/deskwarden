import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../../lib/utils';

const alertVariants = cva('relative w-full rounded-[var(--radius)] border p-4 text-sm', {
  variants: {
    variant: {
      default:
        'border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-card-foreground)]',
      destructive:
        'border-[var(--color-destructive)] bg-[var(--color-destructive)] text-[var(--color-destructive-foreground)]',
    },
  },
  defaultVariants: { variant: 'default' },
});

export interface AlertProps
  extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, ...props }: AlertProps) {
  return <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}
