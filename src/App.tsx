import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Toaster } from 'sonner';
import { useTranslation } from 'react-i18next';

import { Header } from './components/Header';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UpdateDialog } from './components/UpdateDialog';
import { LoginForm } from './app/LoginForm';
import { SettingsPage } from './app/SettingsPage';
import { UnlockForm } from './app/UnlockForm';
import { vaultStatus } from './lib/settings';
import { setLanguage } from './lib/i18n';
import { useVaultDiagnostics } from './lib/useVaultDiagnostics';
import { EnvironmentPanel } from './app/EnvironmentPanel';
import type { VaultState } from './lib/types';

type View = 'login' | 'unlock' | 'settings';

function viewForState(state: VaultState): View {
  if (state === 'unauthenticated') return 'login';
  if (state === 'locked') return 'unlock';
  return 'settings';
}

export default function App() {
  const { i18n } = useTranslation();
  const [view, setView] = useState<View>('login');
  const [loading, setLoading] = useState(true);
  const [statusTick, setStatusTick] = useState(0);
  const [lang, setLang] = useState<'en' | 'zh'>(
    ((i18n.language || 'en').slice(0, 2) as 'en' | 'zh') || 'en'
  );

  // Status probe + subscribe to state changes (spec 07 §3.6). `statusTick`
  // re-runs the probe after the server address changed from the diagnostics
  // panel; a failing probe (CLI missing) just lands on the login view, where
  // the environment panel explains what is wrong.
  useEffect(() => {
    vaultStatus()
      .then((s) => {
        setView(viewForState(s.state));
        setLoading(false);
      })
      .catch(() => {
        setView(viewForState('unauthenticated'));
        setLoading(false);
      });

    const unlistenP = listen<{ state: VaultState }>('vault:state-changed', (event) => {
      setView(viewForState(event.payload.state));
    });
    return () => {
      unlistenP.then((fn) => fn()).catch(() => {});
    };
  }, [statusTick]);

  const { diagnosis, loading: diagnosing, retest } = useVaultDiagnostics(view === 'login');
  const afterServerChanged = () => {
    setStatusTick((n) => n + 1);
    void retest();
  };

  const handleLanguageChange = (next: 'en' | 'zh') => {
    setLang(next);
    // `setLanguage` persists + calls `i18n.changeLanguage`; no double call here.
    void setLanguage(next);
  };

  if (loading) {
    return (
      <ErrorBoundary>
        <div className="p-6 text-sm text-[var(--color-muted-foreground)]">…</div>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <Toaster position="top-center" />
      <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-foreground)]">
        <Header showLanguageSwitch currentLanguage={lang} onLanguageChange={handleLanguageChange} />
        <main className="mx-auto flex max-w-xl flex-col gap-5 p-6">
          {view === 'login' && (
            <EnvironmentPanel
              diagnosis={diagnosis}
              loading={diagnosing}
              onRetest={() => void retest()}
              onServerChanged={afterServerChanged}
            />
          )}
          {view === 'login' && <LoginForm onSuccess={() => setView('settings')} />}
          {view === 'unlock' && <UnlockForm onSuccess={() => setView('settings')} />}
          {view === 'settings' && <SettingsPage />}
        </main>
        <UpdateDialog />
      </div>
    </ErrorBoundary>
  );
}
