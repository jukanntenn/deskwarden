import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Info, RefreshCw } from 'lucide-react';

import { settingsGet, settingsUpdate } from '../lib/settings';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { useVaultDiagnostics } from '../lib/useVaultDiagnostics';
import type { Settings } from '../lib/types';
import { EnvironmentPanel } from './EnvironmentPanel';
import { SelectField as Select } from '../components/ui/select';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { AboutDialog } from '../components/AboutDialog';
import { ManualUpdateDialog } from '../components/ManualUpdateDialog';

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { handleError } = useErrorHandler();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const { diagnosis, loading: diagnosing, retest } = useVaultDiagnostics();

  useEffect(() => {
    settingsGet().then(setSettings).catch(handleError);
  }, [handleError]);

  if (!settings) {
    return (
      <div className="p-6 text-sm text-[var(--color-muted-foreground)]">
        {t('common:status.loading')}
      </div>
    );
  }

  const patch = async (p: Partial<Settings>) => {
    try {
      await settingsUpdate(p);
      setSettings({ ...settings, ...p });
      toast.success(t('settings:saved'));
    } catch (e) {
      handleError(e);
    }
  };

  const themeOptions = [
    { value: 'light', label: t('settings:theme.light') },
    { value: 'dark', label: t('settings:theme.dark') },
    { value: 'system', label: t('settings:theme.system') },
  ];
  const langOptions = [
    { value: 'en', label: t('settings:language.en') },
    { value: 'zh', label: t('settings:language.zh') },
  ];
  const actionOptions = [
    { value: 'username', label: t('settings:autofillAction.username') },
    { value: 'password', label: t('settings:autofillAction.password') },
    { value: 'username_then_password', label: t('settings:autofillAction.username_then_password') },
  ];
  const lockOptions = [
    { value: 'on_app_exit', label: t('settings:autoLock.on_app_exit') },
    { value: 'on_idle', label: t('settings:autoLock.on_idle') },
    { value: 'never', label: t('settings:autoLock.never') },
  ];

  return (
    <div className="flex flex-col gap-5 p-6">
      <h2 className="text-xl font-semibold">{t('settings:title')}</h2>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t('settings:theme.label')}</span>
        <Select
          value={settings.theme ?? 'system'}
          options={themeOptions}
          onValueChange={(v) => patch({ theme: v as Settings['theme'] })}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t('settings:language.label')}</span>
        <Select
          value={settings.language ?? i18n.language.slice(0, 2)}
          options={langOptions}
          onValueChange={(v) => {
            void i18n.changeLanguage(v);
            void patch({ language: v as Settings['language'] });
          }}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t('settings:hotkey.label')}</span>
        <Input
          value={settings.hotkey ?? ''}
          onChange={(e) => setSettings({ ...settings, hotkey: e.target.value })}
          onBlur={(e) => patch({ hotkey: e.target.value })}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t('settings:autofillAction.label')}</span>
        <Select
          value={settings.autofill_default_action ?? 'username_then_password'}
          options={actionOptions}
          onValueChange={(v) =>
            patch({ autofill_default_action: v as Settings['autofill_default_action'] })
          }
        />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span>{t('settings:autoLock.label')}</span>
        <Select
          value={settings.auto_lock ?? 'on_app_exit'}
          options={lockOptions}
          onValueChange={(v) => patch({ auto_lock: v as Settings['auto_lock'] })}
        />
      </label>

      <div className="mt-4 flex flex-col gap-3 border-t border-[var(--color-border)] pt-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Info className="h-4 w-4 text-[var(--color-muted-foreground)]" />
            {t('settings:aboutSection')}
          </div>
          <Button variant="outline" size="sm" onClick={() => setUpdateOpen(true)}>
            <RefreshCw className="mr-2 h-4 w-4" />
            {t('settings:update.check')}
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={() => setAboutOpen(true)}>
          {t('settings:about.title')}
        </Button>
      </div>

      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <ManualUpdateDialog open={updateOpen} onOpenChange={setUpdateOpen} />
      <details className="rounded-[var(--radius)] border border-[var(--color-border)] p-3">
        <summary className="cursor-pointer text-sm font-medium select-none">
          {t('vault:diag.title')}
        </summary>
        <div className="mt-3">
          <EnvironmentPanel
            diagnosis={diagnosis}
            loading={diagnosing}
            compact
            onRetest={() => void retest()}
          />
        </div>
      </details>
    </div>
  );
}
