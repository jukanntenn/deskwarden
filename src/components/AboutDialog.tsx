import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { GitFork, RefreshCw } from 'lucide-react';

import { updaterCheck, getAppVersion } from '../lib/settings';
import { Modal } from './ui/dialog';
import { Button } from './ui/button';

interface AboutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AboutDialog({ open, onOpenChange }: AboutDialogProps) {
  const { t } = useTranslation('settings');
  const [version, setVersion] = useState('');
  const [updateInfo, setUpdateInfo] = useState<{
    version: string;
    current_version: string;
    body: string;
  } | null>(null);

  useEffect(() => {
    if (open && !version) {
      getAppVersion()
        .then(setVersion)
        .catch(() => {});
    }
  }, [open, version]);

  const checkUpdate = async () => {
    try {
      const info = await updaterCheck();
      setUpdateInfo(info);
      if (info) {
        onOpenChange(false);
      }
    } catch {
      // silently ignore
    }
  };

  const openGitHub = () => {
    window.open('https://github.com/jukanntenn/deskwarden', '_blank');
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('about.title')}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--color-primary)] text-lg font-bold text-[var(--color-primary-foreground)]">
            D
          </div>
          <div>
            <div className="text-lg font-semibold">Deskwarden</div>
            <div className="text-sm text-[var(--color-muted-foreground)]">
              {version && 'v' + version}
            </div>
          </div>
        </div>

        <p className="text-sm text-[var(--color-muted-foreground)]">{t('about.description')}</p>

        {updateInfo && (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-secondary)] p-3 text-sm">
            <div className="font-semibold">{t('about.updateAvailable')}</div>
            <div className="text-[var(--color-muted-foreground)]">
              {t('about.updateAvailableDesc', {
                version: updateInfo.version,
                current: updateInfo.current_version,
              })}
            </div>
          </div>
        )}

        <div className="text-xs text-[var(--color-muted-foreground)]">
          <div className="mb-1 font-semibold">{t('about.techStack')}</div>
          <div>Tauri 2 · Rust · React 19 · Vite · Tailwind CSS v4</div>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={checkUpdate}>
            <RefreshCw className="mr-2 h-4 w-4" />
            {t('about.checkUpdate')}
          </Button>
          <Button variant="outline" size="sm" onClick={openGitHub}>
            <GitFork className="mr-2 h-4 w-4" />
            {t('about.github')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
