import { useTranslation } from 'react-i18next';

import { Kbd } from '../components/ui/kbd';

interface OverlayStatusProps {
  /** Total items in the vault summary cache. */
  total: number;
  /** Items matching the active query. */
  shown: number;
  /** Whether a search query is narrowing the list. */
  filtering: boolean;
}

function Hint({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
      <Kbd>{keys}</Kbd>
      <span>{label}</span>
    </span>
  );
}

/** Footer: result count on the left, compact keyboard hints on the right. */
export function OverlayStatus({ total, shown, filtering }: OverlayStatusProps) {
  const { t } = useTranslation();
  const summary = filtering
    ? t('vault:footer.results', { shown, total })
    : t('vault:footer.count', { count: total });

  return (
    <div className="border-border bg-muted/40 text-muted-foreground flex h-9 shrink-0 items-center justify-between gap-2 border-t px-3 text-[11px]">
      <span className="inline-flex shrink-0 items-center gap-1.5 font-medium tabular-nums">
        <span className="bg-success h-1.5 w-1.5 rounded-full" aria-hidden />
        {summary}
      </span>
      <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
        <span className="inline-flex shrink-0 items-center" title={t('vault:footer.navigate')}>
          <Kbd>↑↓</Kbd>
          <span className="sr-only">{t('vault:footer.navigate')}</span>
        </span>
        <Hint keys="↵" label={t('vault:footer.fill')} />
        <Hint keys="Ctrl+↵" label={t('vault:footer.fillBoth')} />
        <Hint keys="Esc" label={t('vault:footer.close')} />
      </div>
    </div>
  );
}
