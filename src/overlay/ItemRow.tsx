import { Globe, Mail, Key } from 'lucide-react';

import type { CipherSummary } from '../lib/types';
import { cn } from '../lib/utils';

interface ItemRowProps {
  item: CipherSummary;
  selected: boolean;
  onSelect: (item: CipherSummary) => void;
}

/** A single vault row. Uses a generic lucide icon — no favicon (spec 10 §3.5). */
export function ItemRow({ item, selected, onSelect }: ItemRowProps) {
  const Icon = item.cipher_type === 1 ? Globe : item.cipher_type === 3 ? Key : Mail;
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className={cn(
        'flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors',
        selected ? 'bg-[var(--color-secondary)]' : 'hover:bg-[var(--color-secondary)]/60'
      )}
    >
      <Icon className="h-4 w-4 shrink-0 text-[var(--color-muted-foreground)]" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-[var(--color-foreground)]">{item.name}</div>
        {item.username && (
          <div className="truncate text-xs text-[var(--color-muted-foreground)]">
            {item.username}
          </div>
        )}
      </div>
      {item.favorite && <span className="text-xs">★</span>}
    </button>
  );
}
