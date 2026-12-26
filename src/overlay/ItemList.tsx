import { useTranslation } from 'react-i18next';

import type { CipherSummary } from '../lib/types';
import { ItemRow } from './ItemRow';

interface ItemListProps {
  items: CipherSummary[];
  query: string;
  selectedIndex: number;
  onSelect: (item: CipherSummary) => void;
  loading?: boolean;
}

/** Pure local filter (spec 07 §3.4) + virtualized-by-the-DOM scroll list. */
export function filterItems(items: CipherSummary[], query: string): CipherSummary[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((it) => {
    const haystack = [it.name, it.username ?? '', ...it.uris].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

/** Clamp a keyboard selection index into the bounds of the filtered list. */
export function clampSelection(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(Math.max(index, 0), count - 1);
}

/**
 * Resolve the cipher the keyboard selection points at.
 *
 * The keyboard index is relative to the *filtered* list the user sees, so it
 * has to be resolved against that same filtered order (spec 07 §3.4).
 * Resolving it against the raw cache list would fill a different cipher than
 * the one highlighted on screen.
 */
export function itemAtSelection(
  items: CipherSummary[],
  query: string,
  index: number
): CipherSummary | undefined {
  const filtered = filterItems(items, query);
  return filtered[clampSelection(index, filtered.length)];
}

export function ItemList({
  items,
  query,
  selectedIndex,
  onSelect,
  loading = false,
}: ItemListProps) {
  const { t } = useTranslation();
  const filtered = filterItems(items, query);

  if (items.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-sm text-[var(--color-muted-foreground)]">
        {loading ? t('vault:loading') : t('vault:emptyState.noItems')}
      </div>
    );
  }
  if (filtered.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-sm text-[var(--color-muted-foreground)]">
        {t('vault:emptyState.noResults')}
      </div>
    );
  }
  return (
    <div className="flex-1 overflow-y-auto py-1">
      {filtered.map((item, idx) => (
        <ItemRow key={item.id} item={item} selected={idx === selectedIndex} onSelect={onSelect} />
      ))}
    </div>
  );
}
