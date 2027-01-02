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
      void check();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const available = status === 'available' ? updateInfo : null;

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('update.title')}>
      <div className="flex flex-col gap-4">
        {status === 'checking' && (
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('update.checking')}
          </div>
        )}

        {status === 'up-to-date' && (
          <div className="text-success flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            {t('update.uptodate')}
          </div>
        )}

        {available && (
          <div className="flex flex-col gap-3">
            <div className="text-sm">
              <span className="font-semibold">{t('update.available')}</span>
              <span className="text-muted-foreground">
                {' '}
                {t('update.availableDescription', {
                  version: available.version,
                  current: available.current_version,
                })}
              </span>
            </div>
            {available.body && (
              <pre className="border-border bg-muted/50 text-foreground max-h-32 overflow-y-auto rounded-lg border p-3 text-xs whitespace-pre-wrap">
                {available.body}
              </pre>
            )}
            <Button variant="primary" onClick={() => void install()}>
              <Download className="h-4 w-4" aria-hidden />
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
            <div className="text-success flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              {t('update.installed')}
            </div>
            <Button variant="primary" onClick={() => void relaunch()}>
              {t('update.relaunching')}
            </Button>
          </div>
        )}

        {status === 'error' && (
          <div className="flex flex-col gap-3">
            <div className="text-destructive flex items-center gap-2 text-sm">
              <AlertCircle className="h-4 w-4" aria-hidden />
              {errorMsg}
            </div>
            <Button variant="outline" onClick={() => void check()}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              {t('update.retry')}
            </Button>
          </div>
        )}

        {(status === 'idle' || status === 'up-to-date' || status === 'error') && (
          <Button variant="outline" onClick={() => void check()}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            {t('update.check')}
          </Button>
        )}
      </div>
    </Modal>
  );
}
