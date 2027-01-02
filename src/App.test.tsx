import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listen } from '@tauri-apps/api/event';
import { toast } from 'sonner';

import { settingsGet, settingsUpdate, vaultDiagnose, vaultStatus } from './lib/settings';
import i18n from './lib/i18n';
import type { Settings, VaultDiagnostics, VaultState, VaultStatus } from './lib/types';
import App from './App';

vi.mock('./lib/settings', () => ({
  settingsGet: vi.fn(),
  settingsUpdate: vi.fn(),
  vaultStatus: vi.fn(),
  vaultDiagnose: vi.fn(),
}));
vi.mock('./lib/theme-provider', () => ({
  useTheme: () => ({ theme: 'dark', resolvedTheme: 'dark', setTheme: vi.fn() }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('sonner', () => ({
  Toaster: ({ theme, position }: { theme: string; position: string }) => (
    <div data-testid="toaster" data-theme={theme} data-position={position} />
  ),
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('./components/Header', () => ({
  Header: ({
    currentLanguage,
    onLanguageChange,
    vaultState,
  }: {
    currentLanguage: string;
    onLanguageChange: (lang: 'en' | 'zh') => void;
    vaultState?: string;
  }) => (
    <header>
      <span data-testid="header-lang">{currentLanguage}</span>
      <span data-testid="header-state">{vaultState}</span>
      <button type="button" onClick={() => onLanguageChange('zh')}>
        switch-zh
      </button>
    </header>
  ),
}));
vi.mock('./app/LoginForm', () => ({
  LoginForm: ({
    defaultEmail,
    onSuccess,
    server,
    onServerChanged,
  }: {
    defaultEmail?: string;
    onSuccess: (email: string) => void;
    server?: { configured: boolean; url: string } | null;
    onServerChanged?: () => void;
  }) => (
    <div data-testid="login-view">
      <span data-testid="login-default-email">{defaultEmail}</span>
      <span data-testid="login-server">
        {server ? `${server.configured}:${server.url}` : 'none'}
      </span>
      <button type="button" onClick={() => onSuccess('alice@example.com')}>
        mock-login-success
      </button>
      <button type="button" onClick={() => onServerChanged?.()}>
        mock-server-changed
      </button>
    </div>
  ),
}));
vi.mock('./app/UnlockForm', () => ({
  UnlockForm: ({
    email,
    onSuccess,
    onSignedOut,
  }: {
    email?: string | null;
    onSuccess: () => void;
    onSignedOut: () => void;
  }) => (
    <div data-testid="unlock-view">
      <span data-testid="unlock-email">{email ?? ''}</span>
      <button type="button" onClick={onSuccess}>
        mock-unlock-success
      </button>
      <button type="button" onClick={onSignedOut}>
        mock-unlock-signout
      </button>
    </div>
  ),
}));
vi.mock('./app/SettingsPage', () => ({
  SettingsPage: ({
    email,
    onLocked,
    onSignedOut,
  }: {
    email?: string | null;
    onLocked: () => void;
    onSignedOut: () => void;
  }) => (
    <div data-testid="settings-view">
      <span data-testid="settings-email">{email ?? ''}</span>
      <button type="button" onClick={onLocked}>
        mock-lock
      </button>
      <button type="button" onClick={onSignedOut}>
        mock-signout
      </button>
    </div>
  ),
}));
vi.mock('./components/UpdateDialog', () => ({ UpdateDialog: () => null }));
vi.mock('./app/EnvironmentPanel', () => ({
  EnvironmentPanel: ({
    diagnosis,
    loading,
    onRetest,
    onServerChanged,
  }: {
    diagnosis: VaultDiagnostics | null;
    loading: boolean;
    onRetest?: () => void;
    onServerChanged?: () => void;
  }) => (
    <div
      data-testid="env-panel"
      data-loading={String(loading)}
      data-has-diagnosis={String(diagnosis !== null)}
    >
      <button type="button" onClick={() => onRetest?.()}>
        env-retest
      </button>
      <button type="button" onClick={() => onServerChanged?.()}>
        env-server-changed
      </button>
    </div>
  ),
}));

const settingsGetMock = vi.mocked(settingsGet);
const settingsUpdateMock = vi.mocked(settingsUpdate);
const vaultStatusMock = vi.mocked(vaultStatus);
const vaultDiagnoseMock = vi.mocked(vaultDiagnose);
const listenMock = vi.mocked(listen);
const toastErrorMock = vi.mocked(toast.error);
vi.spyOn(console, 'error').mockImplementation(() => {});

const SETTINGS: Settings = {
  theme: 'system',
  language: null,
  hotkey: 'Ctrl+Alt+\\',
  autofill_default_action: 'username_then_password',
  auto_lock: 'on_app_exit',
  last_email: 'saved@example.com',
  overlay_width: null,
  overlay_height: null,
};

type EventHandler = (event: { payload: { state: VaultState } }) => void;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function status(overrides: Partial<VaultStatus> = {}): VaultStatus {
  return { state: 'unauthenticated', server_url: null, user_email: null, ...overrides };
}

const DIAGNOSIS: VaultDiagnostics = {
  cli: {
    found: true,
    path: 'C:////Tools////bw.exe',
    kind: 'official',
    version: '2026.11.2',
    nodeOnPath: true,
    installTools: { node: true, npm: true, winget: false, choco: false },
    searchedPaths: [],
  },
  status: null,
  statusError: null,
  server: {
    configured: true,
    url: 'https://vault.example.com',
    reachable: true,
    latencyMs: 42,
    httpStatus: 200,
    issue: null,
    tlsTrusted: true,
    clockSkewSeconds: 0,
  },
  caCert: null,
};

let eventHandler: EventHandler | undefined;

beforeEach(() => {
  eventHandler = undefined;
  settingsGetMock.mockReset();
  settingsUpdateMock.mockReset();
  vaultStatusMock.mockReset();
  vaultDiagnoseMock.mockReset();
  listenMock.mockReset();
  toastErrorMock.mockReset();

  settingsGetMock.mockResolvedValue({ ...SETTINGS });
  settingsUpdateMock.mockResolvedValue(undefined);
  vaultStatusMock.mockResolvedValue(status());
  vaultDiagnoseMock.mockResolvedValue(DIAGNOSIS);
  listenMock.mockImplementation(async (_event, handler) => {
    eventHandler = handler as unknown as EventHandler;
    return () => {};
  });
});

describe('App boot', () => {
  it('shows a loading screen until the probe and preferences have loaded', async () => {
    const probe = deferred<VaultStatus>();
    const prefs = deferred<Settings>();
    vaultStatusMock.mockReturnValue(probe.promise);
    settingsGetMock.mockReturnValue(prefs.promise);
    render(<App />);

    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
    expect(screen.queryByTestId('login-view')).not.toBeInTheDocument();

    await act(async () => {
      probe.resolve(status());
      await Promise.resolve();
    });
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();

    await act(async () => {
      prefs.resolve({ ...SETTINGS });
      await Promise.resolve();
    });
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
  });

  it('shows the login view with the last email and a themed toaster', async () => {
    render(<App />);
    await screen.findByTestId('login-view');

    expect(screen.getByTestId('login-default-email')).toHaveTextContent('saved@example.com');
    expect(screen.getByTestId('login-server')).toHaveTextContent('true:https://vault.example.com');
    expect(screen.getByTestId('header-state')).toHaveTextContent('unauthenticated');
    expect(screen.getByTestId('header-lang')).toHaveTextContent('en');
    expect(screen.getByTestId('toaster')).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByTestId('toaster')).toHaveAttribute('data-position', 'top-center');
  });

  it('renders the login view without server facts while diagnostics are pending', async () => {
    const diagnosis = deferred<VaultDiagnostics>();
    vaultDiagnoseMock.mockReturnValue(diagnosis.promise);
    render(<App />);
    await screen.findByTestId('login-view');

    expect(screen.getByTestId('login-server')).toHaveTextContent('none');

    await act(async () => {
      diagnosis.resolve(DIAGNOSIS);
      await Promise.resolve();
    });
    expect(screen.getByTestId('login-server')).toHaveTextContent('true:https://vault.example.com');
  });

  it('shows the unlock view with the account email for a locked vault', async () => {
    vaultStatusMock.mockResolvedValue(status({ state: 'locked', user_email: 'alice@example.com' }));
    render(<App />);
    await screen.findByTestId('unlock-view');

    expect(screen.getByTestId('unlock-email')).toHaveTextContent('alice@example.com');
    expect(screen.getByTestId('header-state')).toHaveTextContent('locked');
  });

  it('shows the settings view for an unlocked vault', async () => {
    vaultStatusMock.mockResolvedValue(
      status({ state: 'unlocked', user_email: 'alice@example.com' })
    );
    render(<App />);
    await screen.findByTestId('settings-view');

    expect(screen.getByTestId('settings-email')).toHaveTextContent('alice@example.com');
    expect(screen.getByTestId('header-state')).toHaveTextContent('unlocked');
  });

  it('restores the stored language preference', async () => {
    settingsGetMock.mockResolvedValue({ ...SETTINGS, language: 'zh' });
    render(<App />);
    await screen.findByTestId('login-view');

    expect(screen.getByTestId('header-lang')).toHaveTextContent('zh');
    await waitFor(() => expect(i18n.language).toBe('zh'));
    expect(document.documentElement.lang).toBe('zh');
  });

  it('falls back to the default language when none is stored', async () => {
    settingsGetMock.mockResolvedValue({ ...SETTINGS, last_email: null });
    render(<App />);
    await screen.findByTestId('login-view');
    expect(screen.getByTestId('header-lang')).toHaveTextContent('en');
    expect(i18n.language).toBe('en');
    expect(screen.getByTestId('login-default-email')).toHaveTextContent('');
  });

  it('still signs in when preferences cannot be read', async () => {
    settingsGetMock.mockRejectedValue(new Error('store offline'));
    render(<App />);
    await screen.findByTestId('login-view');

    expect(screen.getByTestId('login-default-email')).toHaveTextContent('');
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('reports vault probe failures but still shows the login view', async () => {
    vaultStatusMock.mockRejectedValue({
      code: 'CLI_NOT_FOUND',
      message: 'Bitwarden CLI not found',
      suggestion: 'install_cli',
    });
    render(<App />);
    await screen.findByTestId('login-view');

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
  });

  it('ignores probe and preference responses that arrive after unmount', async () => {
    const probe = deferred<VaultStatus>();
    const prefs = deferred<Settings>();
    vaultStatusMock.mockReturnValue(probe.promise);
    settingsGetMock.mockReturnValue(prefs.promise);
    const { unmount } = render(<App />);
    unmount();

    await act(async () => {
      probe.resolve(status({ state: 'locked', user_email: 'late@example.com' }));
      prefs.resolve({ ...SETTINGS, language: 'zh' });
      await Promise.resolve();
    });
    expect(i18n.language).toBe('en');
  });

  it('ignores failures that arrive after unmount', async () => {
    const probe = deferred<VaultStatus>();
    const prefs = deferred<Settings>();
    vaultStatusMock.mockReturnValue(probe.promise);
    settingsGetMock.mockReturnValue(prefs.promise);
    const { unmount } = render(<App />);
    unmount();

    await act(async () => {
      probe.reject(new Error('late probe failure'));
      prefs.reject(new Error('late prefs failure'));
      await Promise.resolve();
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('unsubscribes from vault events on unmount', async () => {
    const unlisten = vi.fn();
    listenMock.mockResolvedValue(unlisten as unknown as () => void);
    const { unmount } = render(<App />);
    await screen.findByTestId('login-view');

    unmount();
    await waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1));
  });

  it('swallows failures while unsubscribing from vault events', async () => {
    const unlisten = vi.fn(() => {
      throw new Error('bridge gone');
    });
    listenMock.mockResolvedValue(unlisten as unknown as () => void);
    const { unmount } = render(<App />);
    await screen.findByTestId('login-view');

    unmount();
    await waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1));
  });
});

describe('App vault flows', () => {
  it('moves to settings after signing in and remembers the email', async () => {
    render(<App />);
    await screen.findByTestId('login-view');

    fireEvent.click(screen.getByRole('button', { name: 'mock-login-success' }));

    expect(screen.getByTestId('settings-view')).toBeInTheDocument();
    expect(screen.getByTestId('settings-email')).toHaveTextContent('alice@example.com');
    expect(screen.getByTestId('header-state')).toHaveTextContent('unlocked');
    expect(settingsUpdateMock).toHaveBeenCalledWith({ last_email: 'alice@example.com' });
  });

  it('signs in even when remembering the email fails', async () => {
    settingsUpdateMock.mockRejectedValue(new Error('read-only store'));
    render(<App />);
    await screen.findByTestId('login-view');

    fireEvent.click(screen.getByRole('button', { name: 'mock-login-success' }));
    expect(screen.getByTestId('settings-view')).toBeInTheDocument();
    await waitFor(() => expect(settingsUpdateMock).toHaveBeenCalled());
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('moves to settings after unlocking', async () => {
    vaultStatusMock.mockResolvedValue(status({ state: 'locked', user_email: 'alice@example.com' }));
    render(<App />);
    await screen.findByTestId('unlock-view');

    fireEvent.click(screen.getByRole('button', { name: 'mock-unlock-success' }));
    expect(screen.getByTestId('settings-view')).toBeInTheDocument();
    expect(screen.getByTestId('header-state')).toHaveTextContent('unlocked');
  });

  it('returns to unlock when the vault is locked and forgets the email on sign-out', async () => {
    vaultStatusMock.mockResolvedValue(
      status({ state: 'unlocked', user_email: 'alice@example.com' })
    );
    render(<App />);
    await screen.findByTestId('settings-view');

    fireEvent.click(screen.getByRole('button', { name: 'mock-lock' }));
    expect(screen.getByTestId('unlock-view')).toBeInTheDocument();
    expect(screen.getByTestId('unlock-email')).toHaveTextContent('alice@example.com');

    fireEvent.click(screen.getByRole('button', { name: 'mock-unlock-success' }));
    fireEvent.click(screen.getByRole('button', { name: 'mock-signout' }));
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
    expect(screen.getByTestId('header-state')).toHaveTextContent('unauthenticated');

    act(() => {
      eventHandler?.({ payload: { state: 'locked' } });
    });
    expect(screen.getByTestId('unlock-view')).toBeInTheDocument();
    expect(screen.getByTestId('unlock-email')).toHaveTextContent('');
  });

  it('returns to login when signing out from the unlock screen', async () => {
    vaultStatusMock.mockResolvedValue(status({ state: 'locked', user_email: 'alice@example.com' }));
    render(<App />);
    await screen.findByTestId('unlock-view');

    fireEvent.click(screen.getByRole('button', { name: 'mock-unlock-signout' }));
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
    expect(screen.getByTestId('header-state')).toHaveTextContent('unauthenticated');
  });

  it('follows vault:state-changed events', async () => {
    vaultStatusMock.mockResolvedValue(
      status({ state: 'unlocked', user_email: 'alice@example.com' })
    );
    render(<App />);
    await screen.findByTestId('settings-view');
    expect(listenMock).toHaveBeenCalledWith('vault:state-changed', expect.any(Function));

    act(() => {
      eventHandler?.({ payload: { state: 'locked' } });
    });
    expect(screen.getByTestId('unlock-view')).toBeInTheDocument();

    act(() => {
      eventHandler?.({ payload: { state: 'unlocked' } });
    });
    expect(screen.getByTestId('settings-view')).toBeInTheDocument();

    act(() => {
      eventHandler?.({ payload: { state: 'unauthenticated' } });
    });
    expect(screen.getByTestId('login-view')).toBeInTheDocument();
  });
});

describe('App language switching', () => {
  it('applies and persists language changes from the header', async () => {
    render(<App />);
    await screen.findByTestId('login-view');

    fireEvent.click(screen.getByRole('button', { name: 'switch-zh' }));

    expect(screen.getByTestId('header-lang')).toHaveTextContent('zh');
    expect(localStorage.getItem('deskwarden-lang')).toBe('zh');
    expect(settingsUpdateMock).toHaveBeenCalledWith({ language: 'zh' });
    await waitFor(() => expect(i18n.language).toBe('zh'));
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('reports failures when persisting the language fails', async () => {
    settingsUpdateMock.mockRejectedValue({
      code: 'INTERNAL_ERROR',
      message: 'store offline',
      suggestion: 'restart_app',
    });
    render(<App />);
    await screen.findByTestId('login-view');

    fireEvent.click(screen.getByRole('button', { name: 'switch-zh' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('header-lang')).toHaveTextContent('zh');
  });
});

describe('App environment diagnostics', () => {
  it('opens the diagnostics modal and rechecks after a retest or server change', async () => {
    render(<App />);

    expect(await screen.findByTestId('login-view')).toBeInTheDocument();
    const bar = await screen.findByRole('button', { name: 'Environment check' });
    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(1));

    fireEvent.click(bar);
    const panel = await screen.findByTestId('env-panel');
    expect(panel).toHaveAttribute('data-has-diagnosis', 'true');
    expect(panel).toHaveAttribute('data-loading', 'false');

    fireEvent.click(screen.getByText('env-retest'));
    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByText('env-server-changed'));
    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(vaultStatusMock).toHaveBeenCalledTimes(2));
  });

  it('rechecks diagnostics and status when the login form saves a server', async () => {
    render(<App />);
    await screen.findByTestId('login-view');
    await screen.findByRole('button', { name: 'Environment check' });
    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'mock-server-changed' }));

    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(vaultStatusMock).toHaveBeenCalledTimes(2));
  });
});
