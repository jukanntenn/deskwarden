import { Select } from '@base-ui/react/select';

import { cn } from '../../lib/utils';

interface Option {
  value: string;
  label: string;
}

interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: Option[];
  className?: string;
  'aria-label'?: string;
}

/** Select dropdown backed by base-ui (spec 10 §3.3). */
export function SelectField({ value, onValueChange, options, className, ...rest }: SelectProps) {
  return (
    <Select.Root
      value={value}
      onValueChange={(v: unknown) => onValueChange(String(v ?? ''))}
      {...rest}
    >
      <Select.Trigger
        className={cn(
          'flex h-10 w-full items-center justify-between rounded-[var(--radius)] border border-[var(--color-border)] bg-transparent px-3 py-2 text-sm text-[var(--color-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--color-ring)] focus-visible:outline-none',
          className
        )}
      >
        <Select.Value />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={4}>
          <Select.Popup className="z-50 mt-1 max-h-60 w-full overflow-auto rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-card)] p-1 text-[var(--color-card-foreground)] shadow-lg">
            {options.map((opt) => (
              <Select.Item
                key={opt.value}
                value={opt.value}
                className="cursor-pointer rounded px-2 py-1.5 text-sm hover:bg-[var(--color-secondary)] data-[selected]:bg-[var(--color-secondary)]"
              >
                <Select.ItemText>{opt.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
