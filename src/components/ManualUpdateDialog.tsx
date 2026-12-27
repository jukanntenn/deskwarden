import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { RefreshCw, Download, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

import { updaterCheck, updaterInstall, updaterRelaunch } from '../lib/settings';
import { Modal } from './ui/dialog';
import { Progress } from './ui/progress';
import { Button } from './ui/button';
import { useErrorHandler } from '../lib/errors/useErrorHandler';

type UpdateStatus =
  'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'installed' | 'error';

interface ManualUpdateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ManualUpdateDialog({ open, onOpenChange }: ManualUpdateDialogProps) {
  const { t } = useTranslation('settings');
  const { handleError } = useErrorHandler();
  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [updateInfo, setUpdateInfo] = useState<{
    version: string;
    current_version: string;
    body: string;
  } | null>(null);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const check = async () => {
    setStatus('checking');
    setErrorMsg(null);
    try {
      const info = await updaterCheck();
      if (info) {
        setUpdateInfo(info);
        setStatus('available');
      } else {
        setUpdateInfo(null);
        setStatus('up-to-date');
        toast.success(t('update.uptodate'));
      }
    } catch {
      setStatus('error');
      setErrorMsg(t('update.checkFailed'));
    }
  };

  const install = async () => {
    if (!updateInfo) return;
    setStatus('downloading');
    setProgress(0);
    setErrorMsg(null);
    try {
      await updaterInstall();
      setStatus('installed');
      toast.success(t('update.installed'));
    } catch {
      setStatus('error');
      setErrorMsg(t('update.installFailed'));
    }
  };

  const relaunch = async () => {
    try {
      await updaterRelaunch();
    } catch (e) {
      handleError(e);
    }
  };

  useEffect(() => {
    if (open && status === 'idle') {
      check();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('update.title')}>
      <div className="flex flex-col gap-4">
        {status === 'checking' && (
          <div className="flex items-center gap-2 text-sm text-[var(--color-muted-foreground)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('update.checking')}
          </div>
        )}

        {status === 'up-to-date' && (
          <div className="flex items-center gap-2 text-sm text-emerald-600">
            <CheckCircle2 className="h-4 w-4" />
            {t('update.uptodate')}
          </div>
        )}

        {status === 'available' && updateInfo && (
          <div className="flex flex-col gap-3">
            <div className="text-sm">
              <span className="font-semibold">{t('update.available')}</span>
              <span className="text-[var(--color-muted-foreground)]">
                {' '}
                {t('update.availableDescription', {
                  version: updateInfo.version,
                  current: updateInfo.current_version,
                })}
              </span>
            </div>
            {updateInfo.body && (
              <pre className="max-h-32 overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-secondary)] p-3 text-xs whitespace-pre-wrap text-[var(--color-foreground)]">
                {updateInfo.body}
              </pre>
            )}
            <Button variant="primary" onClick={install}>
              <Download className="mr-2 h-4 w-4" />
              {t('update.install')}
            </Button>
          </div>
        )}

        {status === 'downloading' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-sm">
              <span>{t('update.installing')}</span>
              <span className="font-mono">{progress}%</span>
            </div>
            <Progress value={progress / 100} />
          </div>
        )}

        {status === 'installed' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
              {t('update.installed')}
            </div>
            <Button variant="primary" onClick={relaunch}>
              {t('update.relaunching')}
            </Button>
          </div>
        )}

        {status === 'error' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm text-red-600">
              <AlertCircle className="h-4 w-4" />
              {errorMsg}
            </div>
            <Button variant="outline" onClick={check}>
              <RefreshCw className="mr-2 h-4 w-4" />
              {t('update.retry')}
            </Button>
          </div>
        )}

        {(status === 'idle' || status === 'up-to-date' || status === 'error') && (
          <Button variant="outline" onClick={check}>
            <RefreshCw className="mr-2 h-4 w-4" />
            {t('update.check')}
          </Button>
        )}
      </div>
    </Modal>
  );
}
