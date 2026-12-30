import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import {
  settingsGet,
  settingsUpdate,
  vaultDiagnose,
  vaultLock,
  vaultLogout,
  vaultSync,
} from '../lib/settings';
import { SettingsPage } from './SettingsPage';
import type { Settings, VaultDiagnostics } from '../lib/types';

vi.mock('../lib/settings', () => ({
  settingsGet: vi.fn(),
  settingsUpdate: vi.fn(),
  vaultDiagnose: vi.fn(),
  vaultLock: vi.fn(),
  vaultLogout: vi.fn(),
  vaultSync: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../components/AboutDialog', () => ({
  AboutDialog: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div data-testid="about-dialog">
        <button type="button" onClick={() => onOpenChange(false)}>
          close-about
        </button>
      </div>
    ) : null,
}));
vi.mock('../components/ManualUpdateDialog', () => ({
  ManualUpdateDialog: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div data-testid="update-dialog">
        <button type="button" onClick={() => onOpenChange(false)}>
          close-update
        </button>
      </div>
    ) : null,
}));
vi.mock('./EnvironmentPanel', () => ({
  EnvironmentPanel: ({
    diagnosis,
    loading,
    compact,
    onRetest,
  }: {
    diagnosis: unknown;
    loading: boolean;
    compact?: boolean;
    onRetest: () => void;
  }) => (
    <div
      data-testid="env-panel"
      data-compact={String(Boolean(compact))}
      data-loading={String(loading)}
      data-has-diagnosis={String(Boolean(diagnosis))}
    >
      <button type="button" onClick={onRetest}>
        panel-retest
      </button>
    </div>
  ),
}));

const settingsGetMock = vi.mocked(settingsGet);
const settingsUpdateMock = vi.mocked(settingsUpdate);
const vaultDiagnoseMock = vi.mocked(vaultDiagnose);
const vaultLockMock = vi.mocked(vaultLock);
const vaultLogoutMock = vi.mocked(vaultLogout);
const vaultSyncMock = vi.mocked(vaultSync);
const toastErrorMock = vi.mocked(toast.error);
const toastSuccessMock = vi.mocked(toast.success);
vi.spyOn(console, 'error').mockImplementation(() => {});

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
  server: null,
  caCert: null,
};

const BASE: Settings = {
  theme: 'system',
  language: null,
  hotkey: 'Ctrl+Alt+\\',
  autofill_default_action: 'username_then_password',
  auto_lock: 'on_app_exit',
  last_email: null,
  overlay_width: null,
  overlay_height: null,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(props: Partial<Parameters<typeof SettingsPage>[0]> = {}) {
  const onLocked = vi.fn();
  const onSignedOut = vi.fn();
  render(
    <SettingsPage
      email="alice@example.com"
      onLocked={onLocked}
      onSignedOut={onSignedOut}
      {...props}
    />
  );
  return { onLocked, onSignedOut };
}

async function ready() {
  await screen.findByRole('heading', { name: 'Settings' });
}

beforeEach(() => {
  settingsGetMock.mockReset();
  settingsUpdateMock.mockReset();
  vaultDiagnoseMock.mockReset();
  vaultLockMock.mockReset();
  vaultLogoutMock.mockReset();
  vaultSyncMock.mockReset();
  toastErrorMock.mockReset();
  toastSuccessMock.mockReset();
  settingsGetMock.mockResolvedValue({ ...BASE });
  settingsUpdateMock.mockResolvedValue(undefined);
  vaultDiagnoseMock.mockResolvedValue(DIAGNOSIS);
  vaultLockMock.mockResolvedValue(undefined);
  vaultLogoutMock.mockResolvedValue(undefined);
  vaultSyncMock.mockResolvedValue(undefined);
});

describe('SettingsPage loading', () => {
  it('shows a skeleton while loading and then renders the loaded settings', async () => {
    const pending = deferred<Settings>();
    settingsGetMock.mockReturnValue(pending.promise);
    setup();

    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Settings' })).not.toBeInTheDocument();

    await act(async () => {
      pending.resolve({ ...BASE });
      await Promise.resolve();
    });

    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByLabelText('Overlay hotkey')).toHaveValue('Ctrl+Alt+\\');
    expect(screen.getByRole('combobox', { name: 'Default autofill action' })).toHaveTextContent(
      'Username + Tab + Password'
    );
    expect(screen.getByRole('combobox', { name: 'Auto-lock' })).toHaveTextContent('When app exits');
    expect(screen.getByText('Unlocked')).toBeInTheDocument();
  });

  it('renders a dash when the account email is unknown', async () => {
    setup({ email: null });
    await ready();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('applies defaults when optional preferences are unset', async () => {
    settingsGetMock.mockResolvedValue({
      ...BASE,
      hotkey: null,
      autofill_default_action: null,
      auto_lock: null,
    });
    setup();
    await ready();
    expect(screen.getByLabelText('Overlay hotkey')).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Default autofill action' })).toHaveTextContent(
      'Username + Tab + Password'
    );
    expect(screen.getByRole('combobox', { name: 'Auto-lock' })).toHaveTextContent('When app exits');
  });

  it('falls back to safe defaults and reports errors when settings cannot be read', async () => {
    settingsGetMock.mockRejectedValue({
      code: 'INTERNAL_ERROR',
      message: 'store offline',
      suggestion: 'restart_app',
    });
    setup();
    await ready();
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Overlay hotkey')).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Auto-lock' })).toHaveTextContent('When app exits');
  });

  it('ignores settings that resolve after unmount', async () => {
    const pending = deferred<Settings>();
    settingsGetMock.mockReturnValue(pending.promise);
    const { unmount } = render(
      <SettingsPage email={null} onLocked={() => {}} onSignedOut={() => {}} />
    );
    unmount();
    await act(async () => {
      pending.resolve({ ...BASE });
      await Promise.resolve();
    });
    expect(settingsGetMock).toHaveBeenCalledTimes(1);
  });

  it('ignores settings failures that arrive after unmount', async () => {
    const pending = deferred<Settings>();
    settingsGetMock.mockReturnValue(pending.promise);
    const { unmount } = render(
      <SettingsPage email={null} onLocked={() => {}} onSignedOut={() => {}} />
    );
    unmount();
    await act(async () => {
      pending.reject(new Error('late'));
      await Promise.resolve();
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
  });
});

describe('SettingsPage vault actions', () => {
  it('syncs with a busy state and confirms with a toast', async () => {
    const user = userEvent.setup();
    const pending = deferred<void>();
    vaultSyncMock.mockReturnValue(pending.promise);
    setup();
    await ready();

    await user.click(screen.getByRole('button', { name: 'Sync now' }));

    const syncing = screen.getByRole('button', { name: 'Syncing…' });
    expect(syncing).toBeDisabled();
    expect(syncing).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Lock vault' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();
    expect(vaultSyncMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledWith('Vault synced.'));
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeEnabled();
  });

  it('locks the vault and notifies the parent', async () => {
    const user = userEvent.setup();
    const pending = deferred<void>();
    vaultLockMock.mockReturnValue(pending.promise);
    const { onLocked } = setup();
    await ready();

    await user.click(screen.getByRole('button', { name: 'Lock vault' }));
    expect(screen.getByRole('button', { name: 'Locking…' })).toBeDisabled();

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(onLocked).toHaveBeenCalledTimes(1));
    expect(vaultLockMock).toHaveBeenCalledTimes(1);
  });

  it('signs out and notifies the parent', async () => {
    const user = userEvent.setup();
    const pending = deferred<void>();
    vaultLogoutMock.mockReturnValue(pending.promise);
    const { onSignedOut } = setup();
    await ready();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.getByRole('button', { name: 'Signing out…' })).toBeDisabled();

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1));
    expect(vaultLogoutMock).toHaveBeenCalledTimes(1);
  });

  it('reports vault action failures and re-enables the buttons', async () => {
    const user = userEvent.setup();
    vaultSyncMock.mockRejectedValue({
      code: 'VAULT_SYNC_FAILED',
      message: 'sync failed',
      suggestion: 'retry_later',
    });
    setup();
    await ready();

    await user.click(screen.getByRole('button', { name: 'Sync now' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(toastErrorMock.mock.calls[0][0]).toBe('Vault sync failed. Try again later.');
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeEnabled();
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });
});

describe('SettingsPage hotkey', () => {
  it('saves a trimmed hotkey on blur with saving then saved feedback', async () => {
    const pending = deferred<void>();
    settingsUpdateMock.mockReturnValue(pending.promise);
    setup();
    await ready();

    const input = screen.getByLabelText('Overlay hotkey');
    fireEvent.change(input, { target: { value: '  Ctrl+Shift+K  ' } });
    fireEvent.blur(input);

    expect(settingsUpdateMock).toHaveBeenCalledWith({ hotkey: 'Ctrl+Shift+K' });
    expect(input).toHaveValue('Ctrl+Shift+K');
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  it('commits with Enter and ignores other keys', async () => {
    setup();
    await ready();

    const input = screen.getByLabelText('Overlay hotkey');
    input.focus();
    fireEvent.change(input, { target: { value: 'Ctrl+Shift+J' } });
    fireEvent.keyDown(input, { key: 'a' });
    expect(settingsUpdateMock).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(settingsUpdateMock).toHaveBeenCalledWith({ hotkey: 'Ctrl+Shift+J' })
    );
  });

  it('does not save when the trimmed hotkey is unchanged', async () => {
    setup();
    await ready();

    const input = screen.getByLabelText('Overlay hotkey');
    fireEvent.change(input, { target: { value: '  Ctrl+Alt+\\  ' } });
    fireEvent.blur(input);

    expect(input).toHaveValue('Ctrl+Alt+\\');
    expect(settingsUpdateMock).not.toHaveBeenCalled();
  });

  it('does not save an empty hotkey when none is configured', async () => {
    settingsGetMock.mockResolvedValue({ ...BASE, hotkey: null });
    setup();
    await ready();

    const input = screen.getByLabelText('Overlay hotkey');
    fireEvent.blur(input);

    expect(input).toHaveValue('');
    expect(settingsUpdateMock).not.toHaveBeenCalled();
  });

  it('clears the draft back to empty when saving the first hotkey fails', async () => {
    settingsGetMock.mockResolvedValue({ ...BASE, hotkey: null });
    settingsUpdateMock.mockRejectedValue({
      code: 'CONFIG_INVALID_HOTKEY',
      message: 'Invalid hotkey',
    });
    setup();
    await ready();

    const input = screen.getByLabelText('Overlay hotkey');
    fireEvent.change(input, { target: { value: 'bogus' } });
    fireEvent.blur(input);

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(input).toHaveValue('');
  });

  it('restores the previous hotkey and reports errors when saving fails', async () => {
    settingsUpdateMock.mockRejectedValue({
      code: 'CONFIG_INVALID_HOTKEY',
      message: 'Invalid hotkey',
    });
    setup();
    await ready();

    const input = screen.getByLabelText('Overlay hotkey');
    fireEvent.change(input, { target: { value: 'bogus' } });
    fireEvent.blur(input);

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(input).toHaveValue('Ctrl+Alt+\\');
    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('fades the Saved indicator back to idle and restarts its timer on a new save', async () => {
    vi.useFakeTimers();
    try {
      render(<SettingsPage email={null} onLocked={() => {}} onSignedOut={() => {}} />);
      await act(async () => {
        await Promise.resolve();
      });

      const input = screen.getByLabelText('Overlay hotkey');
      fireEvent.change(input, { target: { value: 'Ctrl+Shift+M' } });
      await act(async () => {
        fireEvent.blur(input);
      });
      expect(screen.getByRole('status')).toHaveTextContent('Saved');

      fireEvent.change(input, { target: { value: 'Ctrl+Shift+N' } });
      await act(async () => {
        fireEvent.blur(input);
      });
      expect(screen.getByRole('status')).toHaveTextContent('Saved');

      act(() => {
        vi.advanceTimersByTime(1500);
      });
      expect(screen.getByRole('status')).toHaveTextContent('Saved');

      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.getByRole('status')).toHaveTextContent('');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('SettingsPage selects', () => {
  it('persists the default autofill action', async () => {
    const user = userEvent.setup();
    setup();
    await ready();

    const trigger = screen.getByRole('combobox', { name: 'Default autofill action' });
    expect(trigger).toHaveTextContent('Username + Tab + Password');

    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Password only' }));

    await waitFor(() =>
      expect(settingsUpdateMock).toHaveBeenCalledWith({ autofill_default_action: 'password' })
    );
    expect(trigger).toHaveTextContent('Password only');
  });

  it('persists the auto-lock preference and rolls back when saving fails', async () => {
    const user = userEvent.setup();
    settingsUpdateMock.mockRejectedValue({
      code: 'INTERNAL_ERROR',
      message: 'store offline',
      suggestion: 'restart_app',
    });
    setup();
    await ready();

    const trigger = screen.getByRole('combobox', { name: 'Auto-lock' });
    await user.click(trigger);
    await user.click(await screen.findByRole('option', { name: 'Never' }));

    await waitFor(() => expect(settingsUpdateMock).toHaveBeenCalledWith({ auto_lock: 'never' }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
    expect(trigger).toHaveTextContent('When app exits');
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});

describe('SettingsPage dialogs', () => {
  it('opens and closes the about dialog from the footer', async () => {
    setup();
    await ready();

    expect(screen.queryByTestId('about-dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'About Deskwarden' }));
    expect(screen.getByTestId('about-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'close-about' }));
    expect(screen.queryByTestId('about-dialog')).not.toBeInTheDocument();
  });

  it('opens and closes the update dialog from the footer', async () => {
    setup();
    await ready();

    expect(screen.queryByTestId('update-dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(screen.getByTestId('update-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'close-update' }));
    expect(screen.queryByTestId('update-dialog')).not.toBeInTheDocument();
  });

  it('shows the environment report in a dialog and re-checks on demand', async () => {
    setup();
    await ready();
    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('env-panel')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Environment check' }));
    expect(screen.getByRole('heading', { name: 'Environment check' })).toBeInTheDocument();
    const panel = screen.getByTestId('env-panel');
    expect(panel).toHaveAttribute('data-compact', 'true');
    expect(panel).toHaveAttribute('data-loading', 'false');
    expect(panel).toHaveAttribute('data-has-diagnosis', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'panel-retest' }));
    await waitFor(() => expect(vaultDiagnoseMock).toHaveBeenCalledTimes(2));
  });
});
