import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, RefreshCw } from 'lucide-react';

import logo from '../../src-tauri/icons/128x128.png';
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
    if (!open || version) return;
    let active = true;
    getAppVersion()
      .then((v) => {
        if (active) setVersion(v);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, version]);

  const checkUpdate = async () => {
    try {
      const info = await updaterCheck();
      setUpdateInfo(info);
      if (info) onOpenChange(false);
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
          <img src={logo} alt="" aria-hidden className="h-12 w-12 rounded-xl shadow-sm" />
          <div className="min-w-0">
            <div className="text-base font-semibold tracking-tight">Deskwarden</div>
            <div className="text-muted-foreground text-xs">{version && 'v' + version}</div>
          </div>
        </div>

        <p className="text-muted-foreground text-sm leading-relaxed">{t('about.description')}</p>

        {updateInfo && (
          <div className="border-primary/25 bg-primary-soft text-primary-soft-foreground rounded-xl border px-3 py-2.5">
            <div className="text-sm font-semibold">{t('about.updateAvailable')}</div>
            <div className="mt-0.5 text-xs">
              {t('about.updateAvailableDesc', {
                version: updateInfo.version,
                current: updateInfo.current_version,
              })}
            </div>
          </div>
        )}

        <div className="border-border bg-muted/50 rounded-xl border px-3 py-2 text-xs">
          <div className="text-foreground mb-0.5 font-medium">{t('about.techStack')}</div>
          <div className="text-muted-foreground">
            Tauri 2 · Rust · React 19 · Vite · Tailwind CSS v4
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void checkUpdate()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {t('about.checkUpdate')}
          </Button>
          <Button variant="outline" size="sm" onClick={openGitHub}>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            {t('about.github')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
