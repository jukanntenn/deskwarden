import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Progress } from '../components/ui/progress';

/**
 * "Filling…" overlay shown during the ~4s `bw get password` spawn (spec 07
 * §3.3). Indeterminate-style progress that fills over a fixed window.
 */
export function FillingProgress({ done }: { done: boolean }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (done) {
      setValue(1);
      return;
    }
    setValue(0);
    const start = Date.now();
    const id = window.setInterval(() => {
      // Animate over ~5s (slightly longer than the expected 4s spawn) so the
      // bar reaches ~80% by the time injection completes.
      const elapsed = Date.now() - start;
      setValue(Math.min(0.95, elapsed / 5000));
    }, 100);
    return () => window.clearInterval(id);
  }, [done]);

  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[var(--color-card)]/95 p-6 text-center">
      <div className="text-sm font-medium text-[var(--color-foreground)]">{t('vault:filling')}</div>
      <Progress value={value} className="max-w-xs" />
    </div>
  );
}
