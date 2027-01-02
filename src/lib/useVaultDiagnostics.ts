import { useCallback, useEffect, useState } from 'react';

import { vaultDiagnose } from './settings';
import type { VaultDiagnostics } from './types';

/**
 * Loads the `vault_diagnose` report once and exposes a `retest` for the
 * "I installed it — check again" button. A failed report never throws: the
 * panel renders an unknown state instead.
 */
export function useVaultDiagnostics(auto = true) {
  const [diagnosis, setDiagnosis] = useState<VaultDiagnostics | null>(null);
  const [loading, setLoading] = useState(false);
  const run = useCallback(async () => {
    setLoading(true);
    try {
      setDiagnosis(await vaultDiagnose());
    } catch {
      setDiagnosis(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (auto) void run();
  }, [auto, run]);
  return { diagnosis, loading, retest: run };
}
