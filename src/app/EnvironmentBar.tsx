import { useTranslation } from 'react-i18next';
import { Activity, ChevronRight, Loader2 } from 'lucide-react';

import { hasEnvironmentIssue } from '../lib/environment';
import type { VaultDiagnostics } from '../lib/types';
import { cn } from '../lib/utils';

interface EnvironmentBarProps {
  diagnosis: VaultDiagnostics | null;
  loading: boolean;
  onOpen: () => void;
}

/**
 * Slim environment status pill shown at the bottom corner of the login view.
 * It never takes layout space from the sign-in card; clicking it opens the
 * full environment dialog (CLI / server / clock details and fixes).
 */
export function EnvironmentBar({ diagnosis, loading, onOpen }: EnvironmentBarProps) {
  const { t } = useTranslation();
  const tone = diagnosis === null ? 'muted' : hasEnvironmentIssue(diagnosis) ? 'bad' : 'ok';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('vault:diag.title')}
      className="border-border bg-card/90 text-muted-foreground hover:text-foreground hover:bg-card focus-visible:ring-ring shadow-card flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium backdrop-blur transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <span
        aria-hidden
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          tone === 'ok' && 'bg-success',
          tone === 'bad' && 'bg-destructive',
          tone === 'muted' && 'bg-muted-foreground'
        )}
      />
      {loading ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
      ) : (
        <Activity className="h-3 w-3" aria-hidden />
      )}
      {t('vault:diag.title')}
      <ChevronRight className="h-3 w-3" aria-hidden />
    </button>
  );
}
