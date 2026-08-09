import { useTranslation } from 'react-i18next';

import type { CipherSummary } from '../lib/types';
import { ItemRow } from './ItemRow';

interface ItemListProps {
  items: CipherSummary[];
  query: string;
  selectedIndex: number;
  onSelect: (item: CipherSummary) => void;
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

export function ItemList({ items, query, selectedIndex, onSelect }: ItemListProps) {
  const { t } = useTranslation();
  const filtered = filterItems(items, query);

  if (items.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-sm text-[var(--color-muted-foreground)]">
        {t('vault:emptyState.noItems')}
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
