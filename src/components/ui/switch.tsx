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
        'bg-input focus-visible:ring-ring focus-visible:ring-offset-background data-[checked]:bg-primary relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none',
        className
      )}
      {...rest}
    >
      <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-sm transition-transform data-[checked]:translate-x-[18px]" />
    </Switch.Root>
  );
}
