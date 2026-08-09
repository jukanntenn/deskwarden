import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  onEscape: () => void;
}

/** Auto-focused search input (spec 10 §3.4). */
export function SearchBox({ value, onChange, onEscape }: SearchBoxProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);

  // Auto-focus on mount so typing works immediately.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-3 py-2">
      <Search className="h-4 w-4 shrink-0 text-[var(--color-muted-foreground)]" />
      <input
        ref={ref}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onEscape();
          }
        }}
        placeholder={t('vault:search.placeholder')}
        className="w-full bg-transparent text-sm text-[var(--color-foreground)] placeholder:text-[var(--color-muted-foreground)] focus-visible:outline-none"
      />
    </div>
  );
}
