import { Switch } from '@base-ui/react/switch';

import { cn } from '../../lib/utils';

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  className?: string;
  'aria-label'?: string;
}

/** Toggle switch backed by base-ui (spec 10 §3.3). */
export function Toggle({ checked, onCheckedChange, className, ...rest }: SwitchProps) {
  return (
    <Switch.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full bg-[var(--color-secondary)] transition-colors data-[checked]:bg-[var(--color-primary)]',
        className
      )}
      {...rest}
    >
      <Switch.Thumb className="pointer-events-none block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[checked]:translate-x-[22px]" />
    </Switch.Root>
  );
}
