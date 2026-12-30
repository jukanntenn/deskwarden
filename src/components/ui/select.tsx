import type { ReactNode } from 'react';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';

import { cn } from '../../lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  /** Optional leading icon shown in both the trigger and the item row. */
  icon?: ReactNode;
}

interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  className?: string;
  id?: string;
  'aria-label'?: string;
}

/**
 * Classic dropdown select backed by base-ui. Items can carry an icon and the
 * selected one is marked with a check (spec 10 §3.3).
 */
export function SelectField({
  value,
  onValueChange,
  options,
  className,
  id,
  'aria-label': ariaLabel,
}: SelectProps) {
  const selected = options.find((option) => option.value === value);

  return (
    <Select.Root
      items={options.map((option) => ({ value: option.value, label: option.label }))}
      value={value}
      onValueChange={(next: unknown) => onValueChange(String(next))}
    >
      <Select.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          'group border-input bg-card text-foreground hover:border-muted-foreground/45 focus-visible:border-ring focus-visible:ring-ring/25 data-[popup-open]:border-ring data-[popup-open]:ring-ring/25 flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-[calc(var(--radius)-2px)] border px-3 text-sm shadow-xs transition-[border-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:outline-none data-[popup-open]:ring-2',
          className
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.icon && (
            <span className="text-muted-foreground flex shrink-0">{selected.icon}</span>
          )}
          <Select.Value className="truncate" />
        </span>
        <Select.Icon className="text-muted-foreground flex shrink-0 transition-transform duration-150 group-data-[popup-open]:rotate-180">
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={6} alignItemWithTrigger={false} className="z-50">
          <Select.Popup className="border-border bg-popover text-popover-foreground shadow-popover animate-scale-in max-h-60 min-w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-[var(--radius)] border p-1 outline-none">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                className="data-[highlighted]:bg-muted flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-none select-none data-[selected]:font-medium"
              >
                {option.icon && (
                  <span className="text-muted-foreground flex shrink-0">{option.icon}</span>
                )}
                <Select.ItemText className="flex-1 truncate">{option.label}</Select.ItemText>
                <Select.ItemIndicator className="text-primary flex shrink-0">
                  <Check className="h-3.5 w-3.5" aria-hidden />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
