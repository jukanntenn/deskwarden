import { useTranslation } from 'react-i18next';

import type { VaultState } from '../lib/types';

interface OverlayStatusProps {
  state: VaultState;
  hotkeyHint?: string;
}

/** Bottom status bar (spec 10 §3.4). */
export function OverlayStatus({ state, hotkeyHint }: OverlayStatusProps) {
  const { t } = useTranslation();
  const left =
    state === 'unlocked'
      ? t('vault:title')
      : t(`vault:${state === 'locked' ? 'locked' : 'notLoggedIn'}`);
  return (
    <div className="flex items-center justify-between border-t border-[var(--color-border)] px-3 py-1.5 text-xs text-[var(--color-muted-foreground)]">
      <span>{left}</span>
      {hotkeyHint && <span>{hotkeyHint}</span>}
    </div>
  );
}
