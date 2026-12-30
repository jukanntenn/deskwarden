import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';

import { Progress } from '../components/ui/progress';

/**
 * "Filling password…" overlay shown while the Bitwarden CLI resolves the
 * secret (spec 07 §3.3). The bar eases toward 95% over ~5s so it stays
 * honest when the spawn takes a few seconds.
 */
export function FillingProgress() {
  const { t } = useTranslation();
  const [value, setValue] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => {
      setValue(Math.min(0.95, (Date.now() - start) / 5000));
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-card/95 animate-fade-in absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 px-8 text-center backdrop-blur-[2px]"
    >
      <Loader2 className="text-primary h-5 w-5 animate-spin" aria-hidden />
      <div className="text-foreground text-sm font-medium">{t('vault:filling')}</div>
      <Progress value={value} className="max-w-[220px]" aria-label={t('vault:filling')} />
      <p className="text-muted-foreground text-xs">{t('vault:fillingHint')}</p>
    </div>
  );
}
