import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  Activity,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from 'lucide-react';

import { settingsGet, settingsUpdate, vaultLock, vaultLogout, vaultSync } from '../lib/settings';
import { useErrorHandler } from '../lib/errors/useErrorHandler';
import { useVaultDiagnostics } from '../lib/useVaultDiagnostics';
import type { Settings } from '../lib/types';
import { cn } from '../lib/utils';
import { AboutDialog } from '../components/AboutDialog';
import { ManualUpdateDialog } from '../components/ManualUpdateDialog';
import { Button } from '../components/ui/button';
import { Modal } from '../components/ui/dialog';
import { Field } from '../components/ui/field';
import { Input } from '../components/ui/input';
import { SelectField, type SelectOption } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { EnvironmentPanel } from './EnvironmentPanel';

interface SettingsPageProps {
  /** Account email of the unlocked session. */
  email?: string | null;
  onLocked: () => void;
  onSignedOut: () => void;
}

/** Fallback used when the settings store cannot be read. */
const FALLBACK_SETTINGS: Settings = {
  theme: 'system',
  language: null,
  hotkey: null,
  autofill_default_action: 'username_then_password',
  auto_lock: 'on_app_exit',
  last_email: null,
  overlay_width: null,
  overlay_height: null,
};

type SaveState = 'idle' | 'saving' | 'saved';
type VaultAction = 'sync' | 'lock' | 'logout';

/** Loading placeholder matching the two-card settings layout. */
function SettingsSkeleton() {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      aria-label={t('common:status.loading')}
      className="flex w-full max-w-[600px] flex-col gap-3.5"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Skeleton className="h-[196px] rounded-2xl" />
        <Skeleton className="h-[274px] rounded-2xl" />
      </div>
    </div>
  );
}

/**
 * Settings page: loads the dynamic preferences once, then hands them to the
 * interactive card grid. Theme and language live in the navbar, so this page
 * only owns vault actions and autofill behaviour. About, update check and the
 * environment diagnostics open as dialogs so the page never scrolls.
 */
export function SettingsPage({ email, onLocked, onSignedOut }: SettingsPageProps) {
  const { handleError } = useErrorHandler();
  const [initial, setInitial] = useState<Settings | null>(null);
  const handleErrorRef = useRef(handleError);
  handleErrorRef.current = handleError;

  useEffect(() => {
    let active = true;
    settingsGet()
      .then((settings) => {
        if (active) setInitial(settings);
      })
      .catch((error: unknown) => {
        if (!active) return;
        handleErrorRef.current(error);
        setInitial(FALLBACK_SETTINGS);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!initial) {
    return <SettingsSkeleton />;
  }
  return (
    <SettingsContent
      initialSettings={initial}
      email={email}
      onLocked={onLocked}
      onSignedOut={onSignedOut}
    />
  );
}

interface SettingsContentProps {
  initialSettings: Settings;
  email?: string | null;
  onLocked: () => void;
  onSignedOut: () => void;
}

function SettingsContent({ initialSettings, email, onLocked, onSignedOut }: SettingsContentProps) {
  const { t } = useTranslation();
  const { handleError } = useErrorHandler();
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [hotkeyDraft, setHotkeyDraft] = useState(initialSettings.hotkey ?? '');
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [busy, setBusy] = useState<VaultAction | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const { diagnosis, loading: diagnosing, retest } = useVaultDiagnostics();
  const savedTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    },
    []
  );

  /** Optimistically apply a settings patch; revert + toast on failure. */
  const patch = async (partial: Partial<Settings>): Promise<boolean> => {
    const previous = settings;
    setSettings({ ...settings, ...partial });
    setSaveState('saving');
    try {
      await settingsUpdate(partial);
      setSaveState('saved');
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => {
        savedTimer.current = null;
        setSaveState('idle');
      }, 2000);
      return true;
    } catch (error) {
      setSettings(previous);
      setSaveState('idle');
      handleError(error);
      return false;
    }
  };

  const commitHotkey = async () => {
    const next = hotkeyDraft.trim();
    setHotkeyDraft(next);
    if (next === (settings.hotkey ?? '')) return;
    const ok = await patch({ hotkey: next });
    if (!ok) setHotkeyDraft(settings.hotkey ?? '');
  };

  const runVaultAction = async (action: VaultAction) => {
    setBusy(action);
    try {
      if (action === 'sync') {
        await vaultSync();
        toast.success(t('settings:vault.synced'));
      } else if (action === 'lock') {
        await vaultLock();
        onLocked();
      } else {
        await vaultLogout();
        onSignedOut();
      }
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(null);
    }
  };

  const actionOptions: SelectOption[] = [
    { value: 'username', label: t('settings:autofillAction.username') },
    { value: 'password', label: t('settings:autofillAction.password') },
    {
      value: 'username_then_password',
      label: t('settings:autofillAction.username_then_password'),
    },
  ];
  const lockOptions: SelectOption[] = [
    { value: 'on_app_exit', label: t('settings:autoLock.on_app_exit') },
    { value: 'on_idle', label: t('settings:autoLock.on_idle') },
    { value: 'never', label: t('settings:autoLock.never') },
  ];

  return (
    <div className="animate-slide-up flex w-full max-w-[600px] flex-col gap-3.5">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">{t('settings:title')}</h2>
          <p className="text-muted-foreground mt-0.5 text-[13px] leading-snug">
            {t('settings:subtitle')}
          </p>
        </div>
        <span
          role="status"
          aria-live="polite"
          className={cn(
            'flex h-6 shrink-0 items-center gap-1 text-xs font-medium transition-opacity duration-200',
            saveState === 'idle' ? 'opacity-0' : 'opacity-100',
            saveState === 'saved' ? 'text-success' : 'text-muted-foreground'
          )}
        >
          {saveState === 'saving' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
          )}
          {saveState === 'saving'
            ? t('settings:saving')
            : saveState === 'saved'
              ? t('settings:saved')
              : ''}
        </span>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2">
        <section
          aria-labelledby="settings-vault-heading"
          className="border-border bg-card shadow-card flex flex-col gap-3 rounded-2xl border p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3
              id="settings-vault-heading"
              className="flex items-center gap-2 text-sm font-semibold tracking-tight"
            >
              <span className="bg-primary-soft text-primary-soft-foreground flex h-6 w-6 items-center justify-center rounded-lg">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              </span>
              {t('settings:sections.vault')}
            </h3>
            <span className="bg-success-soft text-success-soft-foreground inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium">
              <span className="bg-success h-1.5 w-1.5 rounded-full" aria-hidden />
              {t('common:vaultState.unlocked')}
            </span>
          </div>

          <div className="border-border bg-muted/50 flex items-center gap-2 rounded-xl border px-2.5 py-2">
            <span className="bg-primary-soft text-primary-soft-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full">
              <UserRound className="h-3.5 w-3.5" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="text-muted-foreground text-[10px] leading-tight font-medium tracking-wide uppercase">
                {t('settings:account.label')}
              </div>
              <div className="truncate text-[13px] font-medium" title={email ?? undefined}>
                {email || '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              loading={busy === 'sync'}
              disabled={busy !== null}
              onClick={() => void runVaultAction('sync')}
            >
              {busy !== 'sync' && <RefreshCw className="h-3.5 w-3.5" aria-hidden />}
              {busy === 'sync' ? t('settings:vault.syncing') : t('settings:vault.sync')}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={busy === 'lock'}
                disabled={busy !== null}
                onClick={() => void runVaultAction('lock')}
              >
                {busy !== 'lock' && <Lock className="h-3.5 w-3.5" aria-hidden />}
                {busy === 'lock' ? t('settings:vault.locking') : t('settings:vault.lock')}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                loading={busy === 'logout'}
                disabled={busy !== null}
                onClick={() => void runVaultAction('logout')}
              >
                {busy !== 'logout' && <LogOut className="h-3.5 w-3.5" aria-hidden />}
                {busy === 'logout' ? t('settings:vault.loggingOut') : t('settings:vault.logout')}
              </Button>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="settings-autofill-heading"
          className="border-border bg-card shadow-card flex flex-col gap-2.5 rounded-2xl border p-4"
        >
          <h3
            id="settings-autofill-heading"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight"
          >
            <span className="bg-primary-soft text-primary-soft-foreground flex h-6 w-6 items-center justify-center rounded-lg">
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            </span>
            {t('settings:sections.autofill')}
          </h3>

          <Field
            label={t('settings:hotkey.label')}
            htmlFor="settings-hotkey"
            hint={t('settings:hotkey.hint')}
          >
            <Input
              id="settings-hotkey"
              className="h-9 font-mono text-[13px]"
              value={hotkeyDraft}
              placeholder={t('settings:hotkey.placeholder')}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setHotkeyDraft(e.target.value)}
              onBlur={() => void commitHotkey()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
          </Field>

          <Field label={t('settings:autofillAction.label')} htmlFor="settings-autofill-action">
            <SelectField
              id="settings-autofill-action"
              className="h-9 text-[13px]"
              value={settings.autofill_default_action ?? 'username_then_password'}
              onValueChange={(value) =>
                void patch({
                  autofill_default_action: value as Settings['autofill_default_action'],
                })
              }
              options={actionOptions}
            />
          </Field>

          <Field label={t('settings:autoLock.label')} htmlFor="settings-autolock">
            <SelectField
              id="settings-autolock"
              className="h-9 text-[13px]"
              value={settings.auto_lock ?? 'on_app_exit'}
              onValueChange={(value) => void patch({ auto_lock: value as Settings['auto_lock'] })}
              options={lockOptions}
            />
          </Field>
        </section>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => setAboutOpen(true)}>
          <Info className="h-3.5 w-3.5" aria-hidden />
          {t('settings:about.title')}
        </Button>
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => setDiagOpen(true)}>
            <Activity className="h-3.5 w-3.5" aria-hidden />
            {t('vault:diag.title')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setUpdateOpen(true)}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {t('settings:update.check')}
          </Button>
        </div>
      </div>

      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      <ManualUpdateDialog open={updateOpen} onOpenChange={setUpdateOpen} />
      <Modal
        open={diagOpen}
        onOpenChange={setDiagOpen}
        title={t('vault:diag.title')}
        className="max-w-lg"
      >
        <EnvironmentPanel
          diagnosis={diagnosis}
          loading={diagnosing}
          compact
          onRetest={() => void retest()}
        />
      </Modal>
    </div>
  );
}
