import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Search, X } from 'lucide-react';

import { Kbd } from '../components/ui/kbd';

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

/** Auto-focused search input with a clear button / Esc hint. */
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

  const clear = () => {
    onChange('');
    ref.current?.focus();
  };

  return (
    <div className="border-border flex h-12 shrink-0 items-center gap-2.5 border-b px-3.5">
      <Search className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden />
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
            e.stopPropagation();
            onEscape();
          }
        }}
        placeholder={t('vault:search.placeholder')}
        aria-label={t('vault:search.placeholder')}
        className="text-foreground placeholder:text-muted-foreground/80 min-w-0 flex-1 bg-transparent text-sm focus-visible:outline-none"
      />
      {value ? (
        <button
          type="button"
          onClick={clear}
          aria-label={t('vault:search.clear')}
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : (
        <Kbd>Esc</Kbd>
      )}
    </div>
  );
}
