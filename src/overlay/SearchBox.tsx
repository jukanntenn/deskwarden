import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Search } from 'lucide-react';

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  onEscape: () => void;
  /**
   * Bumped by the parent whenever the overlay is (re)opened. The overlay
   * window is reused across summons, so the input has to be re-focused to
   * keep the auto-focus contract (spec 10 §3.4).
   */
  focusSignal?: number;
}

/** Auto-focused search input (spec 10 §3.4). */
export function SearchBox({ value, onChange, onEscape, focusSignal }: SearchBoxProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);

  // Auto-focus on mount so typing works immediately.
  useEffect(() => {
    ref.current?.focus();
  }, []);

  // Re-focus when the overlay is re-opened: the window is reused, so the
  // input loses focus while the overlay is hidden.
  useEffect(() => {
    if (focusSignal === undefined) return;
    ref.current?.focus();
  }, [focusSignal]);

  return (
    <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-3 py-2">
      <Search className="h-4 w-4 shrink-0 text-[var(--color-muted-foreground)]" />
      <input
        ref={ref}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Escape during an IME composition belongs to the IME (it cancels
          // the candidate), not to the overlay.
          if (e.nativeEvent.isComposing || e.key === 'Process') return;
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
