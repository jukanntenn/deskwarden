import {
  act,
  cleanup as rtlCleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { vaultLogout, vaultSetServer } from '../lib/settings';
import { EnvironmentPanel } from './EnvironmentPanel';
import type { CliDiagnosis, ServerDiagnosis, VaultDiagnostics } from '../lib/types';

vi.mock('../lib/settings', () => ({
  vaultSetServer: vi.fn(),
  vaultLogout: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const vaultSetServerMock = vi.mocked(vaultSetServer);
const vaultLogoutMock = vi.mocked(vaultLogout);
const toastErrorMock = vi.mocked(toast.error);
const toastSuccessMock = vi.mocked(toast.success);

const CLI: CliDiagnosis = {
  found: true,
  path: 'C://Tools//bw.exe',
  kind: 'official',
  version: '2026.11.2',
  nodeOnPath: true,
  installTools: { node: true, npm: true, winget: false, choco: false },
  searchedPaths: [],
};

const SERVER: ServerDiagnosis = {
  configured: true,
  url: 'https://vault.example.com',
  reachable: true,
  latencyMs: 42,
  httpStatus: 200,
  issue: null,
  tlsTrusted: true,
  clockSkewSeconds: 0,
};

function report(overrides: Partial<VaultDiagnostics> = {}): VaultDiagnostics {
  return { cli: CLI, status: null, statusError: null, server: SERVER, caCert: null, ...overrides };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderPanel(overrides: Partial<Parameters<typeof EnvironmentPanel>[0]> = {}) {
  const onRetest = vi.fn();
  const onServerChanged = vi.fn();
  render(
    <EnvironmentPanel
      diagnosis={report()}
      loading={false}
      onRetest={onRetest}
      onServerChanged={onServerChanged}
      {...overrides}
    />
  );
  return { onRetest, onServerChanged };
}

beforeEach(() => {
  vaultSetServerMock.mockReset();
  vaultLogoutMock.mockReset();
  toastErrorMock.mockReset();
  toastSuccessMock.mockReset();
  vaultSetServerMock.mockResolvedValue({
    state: 'unauthenticated',
    server_url: null,
    user_email: null,
  });
  vaultLogoutMock.mockResolvedValue(undefined);
});

describe('EnvironmentPanel statuses', () => {
  it('shows a checking state while the report is loading', () => {
    renderPanel({ diagnosis: null, loading: true });

    expect(screen.getByText('Environment check')).toBeInTheDocument();
    expect(screen.getAllByText('Checking…')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Checking…' })).toBeDisabled();
    expect(screen.queryByText('Server')).not.toBeInTheDocument();
    // No early install guide while the CLI probe is still unknown.
    expect(screen.queryByText('Install the Bitwarden CLI')).not.toBeInTheDocument();
  });

  it('renders a healthy CLI and server and re-checks on demand', () => {
    const { onRetest } = renderPanel();

    expect(screen.getByText('bw 2026.11.2 · installed via Official download')).toBeInTheDocument();
    expect(screen.getByText('Path: C://Tools//bw.exe')).toBeInTheDocument();
    expect(screen.getByText('Server')).toBeInTheDocument();
    expect(screen.getByText('https://vault.example.com')).toBeInTheDocument();
    expect(screen.getByText('reachable · 42 ms')).toBeInTheDocument();
    expect(screen.getByText('certificate trusted')).toBeInTheDocument();
    expect(screen.getByText('clock in sync (0 s)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set server address' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onRetest).toHaveBeenCalledTimes(1);
  });

  it('handles a CLI without version, path or known kind', () => {
    renderPanel({
      diagnosis: report({ cli: { ...CLI, version: null, path: null, kind: null } }),
    });
    expect(screen.getByText(/installed via/)).toBeInTheDocument();
    expect(screen.queryByText(/^Path:/)).not.toBeInTheDocument();
  });

  it('shows raw channel names for unknown kinds and node warnings for npm', () => {
    renderPanel({
      diagnosis: report({ cli: { ...CLI, version: null, kind: 'unknown' } }),
    });
    expect(screen.getByText('installed via unknown')).toBeInTheDocument();

    cleanup2();
    renderPanel({
      diagnosis: report({ cli: { ...CLI, kind: 'npm', nodeOnPath: false } }),
    });
    expect(
      screen.getByText('bw 2026.11.2 · installed via npm (needs Node.js)')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'This is the npm build of bw, but node.exe was not found. Install Node.js (LTS) or use another install method.'
      )
    ).toBeInTheDocument();
  });

  it('opens the install guide straight away for a missing CLI on the login view', () => {
    renderPanel({ diagnosis: report({ cli: { ...CLI, found: false, path: null } }) });

    expect(
      screen.getByText(
        'not found — Deskwarden drives the official bw CLI and cannot work without it'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Install the Bitwarden CLI')).toBeInTheDocument();
  });

  it('lets a compact panel toggle the install guide', () => {
    renderPanel({
      diagnosis: report({ cli: { ...CLI, found: false, path: null } }),
      compact: true,
    });

    expect(screen.queryByText('Install the Bitwarden CLI')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Install the CLI' }));
    expect(screen.getByText('Install the Bitwarden CLI')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide install guide' }));
    expect(screen.queryByText('Install the Bitwarden CLI')).not.toBeInTheDocument();
  });
});

describe('EnvironmentPanel server diagnostics', () => {
  it('omits the server block when the report has no server facts', () => {
    renderPanel({ diagnosis: report({ server: null }) });
    expect(screen.queryByText('Server')).not.toBeInTheDocument();
  });

  it('shows probing while loading and not-probed while reachability is unknown', () => {
    renderPanel({
      diagnosis: report({
        server: { ...SERVER, reachable: null, tlsTrusted: null, clockSkewSeconds: null },
      }),
      loading: true,
    });
    expect(screen.getByText('probing…')).toBeInTheDocument();
    expect(screen.queryByText('certificate trusted')).not.toBeInTheDocument();
    expect(screen.queryByText(/clock/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set server address' })).not.toBeInTheDocument();

    cleanup2();
    renderPanel({
      diagnosis: report({
        server: { ...SERVER, reachable: null, tlsTrusted: null, clockSkewSeconds: null },
      }),
      loading: false,
    });
    expect(screen.getByText('not probed')).toBeInTheDocument();
  });

  it('describes an unconfigured server with the cloud default', () => {
    renderPanel({
      diagnosis: report({
        server: {
          ...SERVER,
          configured: false,
          url: 'https://vault.bitwarden.com',
          latencyMs: null,
        },
      }),
    });
    expect(
      screen.getByText(
        'Not configured — the CLI defaults to Bitwarden cloud (https://vault.bitwarden.com). Self-hosted server? Set its address below.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('reachable · 0 ms')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set server address' })).toBeInTheDocument();
  });

  it('reports an untrusted certificate with clock skew and hides server editing', () => {
    renderPanel({
      diagnosis: report({
        server: {
          ...SERVER,
          reachable: false,
          issue: 'tls',
          tlsTrusted: false,
          clockSkewSeconds: -45,
        },
      }),
    });
    expect(
      screen.getByText('not reachable: certificate not trusted — self-signed or private CA')
    ).toBeInTheDocument();
    expect(screen.getByText('certificate not trusted')).toBeInTheDocument();
    expect(
      screen.getByText('clock skew 45 s — authenticator codes will be rejected')
    ).toBeInTheDocument();
    expect(screen.getByText(/Trust the CA: put its PEM path/)).toBeInTheDocument();
    expect(screen.getByText(/Sync this computer’s clock/)).toBeInTheDocument();
    // A TLS failure cannot be fixed by changing the URL.
    expect(screen.queryByRole('button', { name: 'Set server address' })).not.toBeInTheDocument();
  });

  it.each([
    ['dns', 'host not found'],
    ['refused', 'connection refused'],
    ['timeout', 'timed out'],
    ['reset', 'connection reset'],
  ] as const)('maps a %s failure to its message and fix', (issue, message) => {
    renderPanel({
      diagnosis: report({ server: { ...SERVER, reachable: false, issue } }),
    });
    expect(screen.getByText(new RegExp('not reachable: ' + message))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set server address' })).toBeInTheDocument();
  });

  it('uses the network fix for timeouts and the URL fix otherwise', () => {
    renderPanel({
      diagnosis: report({ server: { ...SERVER, reachable: false, issue: 'timeout' } }),
    });
    expect(screen.getByText(/connects directly and ignores the system proxy/)).toBeInTheDocument();

    cleanup2();
    renderPanel({ diagnosis: report({ server: { ...SERVER, reachable: false, issue: null } }) });
    expect(screen.getByText('not reachable')).toBeInTheDocument();
    expect(screen.getByText(/Check the address and port/)).toBeInTheDocument();
  });

  it('treats a missing clock skew reading as in sync', () => {
    renderPanel({
      diagnosis: report({ server: { ...SERVER, clockSkewSeconds: null } }),
    });
    expect(screen.getByText('certificate trusted')).toBeInTheDocument();
    expect(screen.queryByText(/clock in sync/)).not.toBeInTheDocument();
  });

  it('shows not-probed when reachability is omitted entirely', () => {
    renderPanel({
      diagnosis: report({
        server: {
          ...SERVER,
          reachable: undefined as unknown as null,
          tlsTrusted: null,
          clockSkewSeconds: null,
        },
      }),
    });
    expect(screen.getByText('not probed')).toBeInTheDocument();
  });

  it('falls back to unknown for a missing CLI payload', () => {
    renderPanel({
      diagnosis: report({ cli: null as unknown as CliDiagnosis }),
    });
    expect(screen.getByText('Checking…')).toBeInTheDocument();
  });

  it('shows the active extra CA bundle path', () => {
    renderPanel({ diagnosis: report({ caCert: 'C://ca//root.crt' }) });
    expect(screen.getByText('Extra CA bundle in use: C://ca//root.crt')).toBeInTheDocument();
  });
});

describe('EnvironmentPanel server editing', () => {
  function openForm(overrides: Partial<ServerDiagnosis> = {}) {
    renderPanel({
      diagnosis: report({ server: { ...SERVER, reachable: false, issue: 'dns', ...overrides } }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    return screen.getByRole('textbox');
  }

  it('starts empty when an unreachable server has no configured address', () => {
    renderPanel({
      diagnosis: report({
        server: { ...SERVER, configured: false, reachable: false, issue: 'dns' },
      }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('prefills the configured URL and cancels the edit', () => {
    const input = openForm();
    expect(input).toHaveValue('https://vault.example.com');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('starts empty for an unconfigured server and disables saving until a URL is typed', () => {
    renderPanel({
      diagnosis: report({ server: { ...SERVER, configured: false, reachable: true } }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.change(input, { target: { value: 'https://new.example.com' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('saves a new server address with a busy state and notifies the owner', async () => {
    const pending = deferred<{ state: 'unauthenticated'; server_url: null; user_email: null }>();
    vaultSetServerMock.mockReturnValue(pending.promise);
    const { onServerChanged } = renderPanel({
      diagnosis: report({ server: { ...SERVER, reachable: false, issue: 'dns' } }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: 'https://new.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(vaultSetServerMock).toHaveBeenCalledWith('https://new.example.com');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await act(async () => {
      pending.resolve({ state: 'unauthenticated', server_url: null, user_email: null });
      await Promise.resolve();
    });
    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledWith('Server address saved.'));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(onServerChanged).toHaveBeenCalledTimes(1);
  });

  it('offers the Bitwarden cloud URL when no server is configured', async () => {
    renderPanel({
      diagnosis: report({ server: { ...SERVER, configured: false, reachable: true } }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use Bitwarden cloud' }));
    await waitFor(() =>
      expect(vaultSetServerMock).toHaveBeenCalledWith('https://vault.bitwarden.com')
    );
  });

  it('rejects an invalid address inline and keeps the form open', async () => {
    vaultSetServerMock.mockRejectedValue({
      code: 'CONFIG_INVALID_SERVER_URL',
      message: 'bad url',
      suggestion: 'check_server_url',
    });
    openForm();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'not a url' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith(
        'Enter a plain http(s) server address such as https://vault.example.com'
      )
    );
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    expect(screen.queryByText(/refuses to switch servers/)).not.toBeInTheDocument();
  });

  it('asks to log out first and retries after logging out', async () => {
    vaultSetServerMock.mockRejectedValueOnce({
      code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT',
      message: 'logged in',
      suggestion: 'logout_first',
    });
    const { onServerChanged } = renderPanel({
      diagnosis: report({ server: { ...SERVER, reachable: false, issue: 'dns' } }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'https://new.example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const logout = await screen.findByRole('button', { name: 'Log out' });
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(screen.getByText(/refuses to switch servers/)).toBeInTheDocument();

    fireEvent.click(logout);
    await waitFor(() => expect(vaultLogoutMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onServerChanged).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/refuses to switch servers/)).not.toBeInTheDocument();
  });

  it('reports a failed logout', async () => {
    vaultSetServerMock.mockRejectedValueOnce({
      code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT',
      message: 'logged in',
      suggestion: 'logout_first',
    });
    vaultLogoutMock.mockRejectedValueOnce({
      code: 'INTERNAL_ERROR',
      message: 'logout failed',
      suggestion: 'retry',
    });
    openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith('logout failed'));
  });

  it('works without an onServerChanged callback', async () => {
    vaultSetServerMock.mockRejectedValueOnce({
      code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT',
      message: 'logged in',
      suggestion: 'logout_first',
    });
    render(
      <EnvironmentPanel
        diagnosis={report({ server: { ...SERVER, reachable: false, issue: 'dns' } })}
        loading={false}
        onRetest={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Set server address' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Log out' }));
    await waitFor(() => expect(vaultLogoutMock).toHaveBeenCalledTimes(1));

    vaultSetServerMock.mockResolvedValueOnce({
      state: 'unauthenticated',
      server_url: null,
      user_email: null,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalledWith('Server address saved.'));
  });
});

// Local cleanup helper: testing-library's auto cleanup runs after each test but
// some tests render a second panel mid-test.
function cleanup2() {
  rtlCleanup();
}
