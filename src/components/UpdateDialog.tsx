import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';

import { updaterCheck, updaterInstall, updaterRelaunch } from '../lib/settings';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';

/**
 * Periodically checks for an available update (spec 12 §5.3) and prompts the
 * user to download + install. On install the app is relaunched after the
 * updater finishes.
 *
 * Mounted once in the main window (`App`); the overlay window does not run
 * update checks.
 */
export function UpdateDialog() {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);

  const { data: update } = useQuery({
    queryKey: ['updater-check'],
    queryFn: updaterCheck,
    // Check once at mount; we deliberately disable all background refetching
    // so a transient `null` result can never unmount the Modal mid-install
    // (a reconnect/window-focus refetch during `updater_install` would
    // otherwise tear down the dialog).
    staleTime: Infinity,
    retry: 1,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // Stay available while installing even if the query refetches to null.
  const available = installing || (update !== null && update !== undefined && !dismissed);

  async function handleInstall() {
    setInstalling(true);
    try {
      await updaterInstall();
      await updaterRelaunch();
    } catch (e) {
      handleError(e);
      setInstalling(false);
    }
  }

  if (!available) return null;

  return (
    <Modal
      open
      onOpenChange={(open) => setDismissed(!open)}
      title={t('settings:update.available')}
      description={
        update
          ? t('settings:update.availableDescription', {
              version: update.version,
              current: update.current_version,
            })
          : undefined
      }
    >
      {update?.body && (
        <div className="border-border bg-muted/50 text-muted-foreground mb-4 max-h-40 overflow-y-auto rounded-xl border p-3 text-sm leading-relaxed whitespace-pre-line">
          {update.body}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setDismissed(true)} disabled={installing}>
          {t('settings:update.later')}
        </Button>
        <Button onClick={handleInstall} loading={installing}>
          {!installing && <Sparkles className="h-4 w-4" aria-hidden />}
          {installing ? t('settings:update.installing') : t('settings:update.install')}
        </Button>
      </div>
    </Modal>
  );
}
