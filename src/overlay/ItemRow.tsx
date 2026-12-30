import { useEffect, useRef, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CreditCard,
  FileText,
  Globe,
  IdCard,
  KeyRound,
  Star,
  Terminal,
  type LucideProps,
} from 'lucide-react';

import { Kbd } from '../components/ui/kbd';
import type { CipherSummary } from '../lib/types';
import { cn } from '../lib/utils';

interface ItemRowProps {
  item: CipherSummary;
  selected: boolean;
  onSelect: (item: CipherSummary) => void;
}

/** Cipher type → glyph (Bitwarden: 1 Login, 2 Note, 3 Card, 4 Identity, 5 SSH). */
const TYPE_ICONS: Record<number, ComponentType<LucideProps>> = {
  1: Globe,
  2: FileText,
  3: CreditCard,
  4: IdCard,
  5: Terminal,
};

const TYPE_TONES: Record<number, string> = {
  1: 'bg-primary-soft text-primary-soft-foreground',
  2: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  3: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  4: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  5: 'bg-slate-500/10 text-slate-700 dark:text-slate-300',
};

const TYPE_LABEL_KEYS: Record<number, string> = {
  1: 'vault:types.login',
  2: 'vault:types.secureNote',
  3: 'vault:types.card',
  4: 'vault:types.identity',
  5: 'vault:types.sshKey',
};

/** A single vault row. Generic lucide icon only — no favicon (spec 10 §3.5). */
export function ItemRow({ item, selected, onSelect }: ItemRowProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);
  const Icon = TYPE_ICONS[item.cipher_type] ?? KeyRound;
  const typeLabel = t(TYPE_LABEL_KEYS[item.cipher_type] ?? 'vault:types.other');

  // Keyboard navigation must keep the highlighted row visible in long lists.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <button
      ref={ref}
      type="button"
      role="option"
      aria-selected={selected}
      onClick={() => onSelect(item)}
      className={cn(
        'focus-visible:bg-muted relative flex w-full items-center gap-2.5 px-3.5 py-2 text-left transition-colors focus-visible:outline-none',
        selected ? 'bg-primary-soft' : 'hover:bg-muted/70'
      )}
    >
      {selected && (
        <span
          aria-hidden
          className="bg-primary absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full"
        />
      )}
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
          TYPE_TONES[item.cipher_type] ?? 'bg-muted text-muted-foreground'
        )}
      >
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="text-foreground truncate text-[13px] leading-5 font-medium">
            {item.name}
          </span>
          {item.favorite && (
            <span className="inline-flex shrink-0 items-center text-amber-500">
              <Star className="h-3 w-3 fill-current" aria-hidden />
              <span className="sr-only">{t('vault:types.favorite')}</span>
            </span>
          )}
        </span>
        <span className="text-muted-foreground block truncate text-xs leading-4">
          {item.username || typeLabel}
        </span>
      </span>
      {selected && <Kbd className="bg-card/70">↵</Kbd>}
    </button>
  );
}
