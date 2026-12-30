import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Inbox, RefreshCw, SearchX, TriangleAlert } from 'lucide-react';

import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import type { CipherSummary } from '../lib/types';
import { ItemRow } from './ItemRow';

interface ItemListProps {
  items: CipherSummary[];
  query: string;
  selectedIndex: number;
  onSelect: (item: CipherSummary) => void;
  loading?: boolean;
  /** True when the vault query failed and there is nothing cached to show. */
  error?: boolean;
  onRetry?: () => void;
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

function ListState({
  icon,
  title,
  hint,
  action,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-5 py-6 text-center">
      <span className="bg-muted text-muted-foreground flex h-10 w-10 items-center justify-center rounded-xl">
        {icon}
      </span>
      <div className="text-foreground text-[13px] font-medium">{title}</div>
      <p className="text-muted-foreground max-w-[260px] text-xs leading-relaxed">{hint}</p>
      {action}
    </div>
  );
}

function ListSkeleton() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('common:status.loading')}
      className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden py-1.5"
    >
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-2.5 px-3.5 py-2">
          <Skeleton className="h-8 w-8 rounded-lg" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-2.5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ItemList({
  items,
  query,
  selectedIndex,
  onSelect,
  loading = false,
  error = false,
  onRetry,
}: ItemListProps) {
  const { t } = useTranslation();
  const trimmedQuery = query.trim();

  if (loading) {
    return <ListSkeleton />;
  }

  if (items.length === 0) {
    if (error) {
      return (
        <ListState
          icon={<TriangleAlert className="h-4.5 w-4.5" aria-hidden />}
          title={t('vault:emptyState.loadFailed')}
          hint={t('vault:emptyState.loadFailedHint')}
          action={
            onRetry && (
              <Button variant="outline" size="sm" className="mt-1" onClick={onRetry}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                {t('vault:emptyState.retry')}
              </Button>
            )
          }
        />
      );
    }
    return (
      <ListState
        icon={<Inbox className="h-4.5 w-4.5" aria-hidden />}
        title={t('vault:emptyState.noItems')}
        hint={t('vault:emptyState.noItemsHint')}
      />
    );
  }

  const filtered = filterItems(items, query);
  if (filtered.length === 0) {
    return (
      <ListState
        icon={<SearchX className="h-4.5 w-4.5" aria-hidden />}
        title={t('vault:emptyState.noResults')}
        hint={t('vault:emptyState.noResultsHint', { query: trimmedQuery })}
      />
    );
  }

  return (
    <div
      role="listbox"
      aria-label={t('vault:search.placeholder')}
      className="min-h-0 flex-1 overflow-y-auto py-1.5"
    >
      {filtered.map((item, idx) => (
        <ItemRow key={item.id} item={item} selected={idx === selectedIndex} onSelect={onSelect} />
      ))}
    </div>
  );
}
