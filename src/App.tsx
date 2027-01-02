import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Toaster } from 'sonner';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';

import logo from '../src-tauri/icons/128x128.png';
import { Header } from './components/Header';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UpdateDialog } from './components/UpdateDialog';
import { Modal } from './components/ui/dialog';
import { LoginForm } from './app/LoginForm';
import { SettingsPage } from './app/SettingsPage';
import { UnlockForm } from './app/UnlockForm';
import { EnvironmentPanel } from './app/EnvironmentPanel';
import { EnvironmentBar } from './app/EnvironmentBar';
import { settingsGet, settingsUpdate, vaultStatus } from './lib/settings';
import { normalizeLanguage, setLanguage } from './lib/i18n';
import { useTheme } from './lib/theme-provider';
import { useErrorHandler } from './lib/errors/useErrorHandler';
import { useVaultDiagnostics } from './lib/useVaultDiagnostics';
import type { VaultState } from './lib/types';
import { cn } from './lib/utils';

type View = 'login' | 'unlock' | 'settings';

function viewForState(state: VaultState): View {
  if (state === 'unauthenticated') return 'login';
  if (state === 'locked') return 'unlock';
  return 'settings';
}

export default function App() {
  const { t, i18n } = useTranslation();
  const { resolvedTheme } = useTheme();
  const { handleError } = useErrorHandler();
  const [view, setView] = useState<View>('login');
  const [vaultState, setVaultState] = useState<VaultState>('unauthenticated');
  const [email, setEmail] = useState<string | null>(null);
  const [defaultEmail, setDefaultEmail] = useState('');
  const [probed, setProbed] = useState(false);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [statusTick, setStatusTick] = useState(0);
  const [diagOpen, setDiagOpen] = useState(false);
  const [lang, setLang] = useState<'en' | 'zh'>(() => normalizeLanguage(i18n.language));
  const handleErrorRef = useRef(handleError);
  handleErrorRef.current = handleError;

  const loading = !probed || !prefsLoaded;

  // Status probe + subscribe to state changes (spec 07 §3.6). `statusTick`
  // re-runs the probe after the server address changed from the diagnostics
  // panel; a failing probe (CLI missing) just lands on the login view, where
  // the environment bar explains what is wrong.
  useEffect(() => {
    let active = true;
    vaultStatus()
      .then((status) => {
        if (!active) return;
        setVaultState(status.state);
        setEmail(status.user_email);
        setView(viewForState(status.state));
      })
      .catch((error: unknown) => {
        if (active) handleErrorRef.current(error);
      })
      .finally(() => {
        if (active) setProbed(true);
      });

    const unlistenP = listen<{ state: VaultState }>('vault:state-changed', (event) => {
      const next = event.payload.state;
      setVaultState(next);
      if (next === 'unauthenticated') setEmail(null);
      setView(viewForState(next));
    });
    return () => {
      active = false;
      unlistenP.then((fn) => fn()).catch(() => {});
    };
  }, [statusTick]);

  const { diagnosis, loading: diagnosing, retest } = useVaultDiagnostics(view === 'login');
  const afterServerChanged = () => {
    setStatusTick((n) => n + 1);
    void retest();
  };

  // Load dynamic preferences: prefill the last email, restore the language.
  // Theme is restored by the ThemeProvider that wraps the whole app.
  useEffect(() => {
    let active = true;
    settingsGet()
      .then((settings) => {
        if (!active) return;
        setDefaultEmail(settings.last_email ?? '');
        if (settings.language) {
          const stored = normalizeLanguage(settings.language);
          setLang(stored);
          void setLanguage(stored);
        }
      })
      .catch(() => {
        // Preferences are optional for signing in; the vault probe already
        // surfaces any connectivity problem.
      })
      .finally(() => {
        if (active) setPrefsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLanguageChange = (next: 'en' | 'zh') => {
    setLang(next);
    // `setLanguage` persists + calls `i18n.changeLanguage`; no double call here.
    void setLanguage(next);
    settingsUpdate({ language: next }).catch(handleError);
  };

  const handleLoginSuccess = (loginEmail: string) => {
    setEmail(loginEmail);
    setVaultState('unlocked');
    setView('settings');
    // Remember the account for the next login screen; failure is harmless.
    settingsUpdate({ last_email: loginEmail }).catch(() => {});
  };

  const handleUnlocked = () => {
    setVaultState('unlocked');
    setView('settings');
  };

  const handleLocked = () => {
    setVaultState('locked');
    setView('unlock');
  };

  const handleSignedOut = () => {
    setVaultState('unauthenticated');
    setEmail(null);
    setView('login');
  };

  if (loading) {
    return (
      <ErrorBoundary>
        <div
          role="status"
          aria-label={t('common:status.loading')}
          className="bg-background text-foreground flex h-screen flex-col items-center justify-center gap-4"
        >
          <img src={logo} alt="" aria-hidden className="h-11 w-11 rounded-xl shadow-sm" />
          <Loader2 className="text-primary h-4 w-4 animate-spin" aria-hidden />
        </div>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <Toaster position="top-center" theme={resolvedTheme} richColors />
      <div className="bg-background text-foreground flex h-screen flex-col overflow-hidden">
        <Header
          currentLanguage={lang}
          onLanguageChange={handleLanguageChange}
          vaultState={vaultState}
        />
        <main className="relative flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-4">
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="bg-primary-soft/80 absolute -top-28 left-1/2 h-64 w-[520px] -translate-x-1/2 rounded-full blur-3xl" />
          </div>
          <div
            className={cn(
              'relative w-full',
              view === 'settings' ? 'max-w-[600px]' : 'max-w-[420px]'
            )}
          >
            {view === 'login' && (
              <LoginForm
                defaultEmail={defaultEmail}
                onSuccess={handleLoginSuccess}
                server={diagnosis?.server ?? null}
                onServerChanged={afterServerChanged}
              />
            )}
            {view === 'unlock' && (
              <UnlockForm email={email} onSuccess={handleUnlocked} onSignedOut={handleSignedOut} />
            )}
            {view === 'settings' && (
              <SettingsPage email={email} onLocked={handleLocked} onSignedOut={handleSignedOut} />
            )}
          </div>
          {view === 'login' && (
            <div className="absolute right-4 bottom-3 z-10">
              <EnvironmentBar
                diagnosis={diagnosis}
                loading={diagnosing}
                onOpen={() => setDiagOpen(true)}
              />
            </div>
          )}
        </main>
        <UpdateDialog />
        <Modal
          open={diagOpen}
          onOpenChange={setDiagOpen}
          title={t('vault:diag.title')}
          className="max-w-lg"
        >
          <EnvironmentPanel
            diagnosis={diagnosis}
            loading={diagnosing}
            onRetest={() => void retest()}
            onServerChanged={afterServerChanged}
          />
        </Modal>
      </div>
    </ErrorBoundary>
  );
}
