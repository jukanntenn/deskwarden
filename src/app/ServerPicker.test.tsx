import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { CLOUD_EU_URL, CLOUD_US_URL } from '../lib/server';
import { vaultProbeServer, vaultSetServer } from '../lib/settings';
import type { ServerDiagnosis, ServerProbe, ServerIssue, VaultStatus } from '../lib/types';
import { ServerPicker } from './ServerPicker';

vi.mock('../lib/settings', () => ({
  vaultSetServer: vi.fn(),
  vaultProbeServer: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const setServerMock = vi.mocked(vaultSetServer);
const probeMock = vi.mocked(vaultProbeServer);
const toastSuccessMock = vi.mocked(toast.success);
const toastErrorMock = vi.mocked(toast.error);
const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

type PickerProps = Parameters<typeof ServerPicker>[0];

function server(overrides: Partial<ServerDiagnosis> = {}): ServerDiagnosis {
  return {
    configured: false,
    url: CLOUD_US_URL,
    reachable: true,
    latencyMs: 18,
    httpStatus: 200,
    issue: null,
    tlsTrusted: true,
    clockSkewSeconds: 0,
    ...overrides,
  };
}

const OK_PROBE: ServerProbe = {
  reachable: true,
  latencyMs: 23,
  httpStatus: 200,
  issue: null,
  tlsTrusted: true,
  clockSkewSeconds: 0,
};

function status(serverUrl: string | null): VaultStatus {
  return { state: 'unauthenticated', server_url: serverUrl, user_email: null };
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

function renderPicker(overrides: Partial<PickerProps> = {}) {
  const props = {
    server: server(),
    open: false,
    onOpenChange: vi.fn(),
    guidance: false,
    onSaved: vi.fn(),
    ...overrides,
  };
  const view = render(<ServerPicker {...props} />);
  return { ...props, ...view };
}

function openSelfHosted(options: Partial<PickerProps> = {}) {
  const result = renderPicker({ open: true, ...options });
  fireEvent.click(screen.getByRole('button', { name: 'Self-hosted' }));
  return { ...result, input: screen.getByLabelText('Server address') as HTMLInputElement };
}

beforeEach(() => {
  setServerMock.mockReset();
  probeMock.mockReset();
  toastSuccessMock.mockReset();
  toastErrorMock.mockReset();
  consoleErrorSpy.mockReset();
  setServerMock.mockResolvedValue(status('https://vault.example.com'));
  probeMock.mockResolvedValue(OK_PROBE);
});

describe('ServerPicker chip', () => {
  it('shows a checking state before the diagnosis arrives and toggles on click', () => {
    const { onOpenChange } = renderPicker({ server: null });

    const chip = screen.getByRole('button', { name: /Checking vault server…/ });
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(chip);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('collapses an open picker from the chip', () => {
    const { onOpenChange } = renderPicker({ open: true });
    const chip = screen.getByRole('button', { name: /Signing in to/ });
    expect(chip).toHaveAttribute('aria-expanded', 'true');
    expect(chip).toHaveAccessibleName(/Close/);
    fireEvent.click(chip);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('names the effective cloud default, EU cloud and self-hosted servers', () => {
    renderPicker({ server: server() });
    expect(screen.getByRole('button', { name: /Signing in to/ })).toHaveAccessibleName(
      'Signing in to vault.bitwarden.com · Bitwarden cloud Change'
    );
  });

  it('labels an explicitly configured US cloud as Bitwarden cloud', () => {
    renderPicker({ server: server({ configured: true, url: CLOUD_US_URL }) });
    expect(screen.getByRole('button', { name: /Signing in to/ })).toHaveAccessibleName(
      /Bitwarden cloud Change$/
    );
  });

  it('labels the EU region', () => {
    renderPicker({ server: server({ configured: true, url: CLOUD_EU_URL }) });
    expect(screen.getByText(/Bitwarden cloud EU/)).toBeInTheDocument();
  });

  it('labels a custom server as self-hosted', () => {
    renderPicker({ server: server({ configured: true, url: 'https://vault.example.com' }) });
    expect(screen.getByText('vault.example.com')).toBeInTheDocument();
    expect(screen.getByText(/Self-hosted/)).toBeInTheDocument();
  });

  it('flags an unreachable server on the chip and stays quiet when healthy', () => {
    const { container, unmount } = renderPicker({ server: server({ reachable: false }) });
    expect(container.querySelector('.text-destructive')).not.toBeNull();
    unmount();

    const { container: healthy } = renderPicker({ server: server() });
    expect(healthy.querySelector('.text-destructive')).toBeNull();
  });

  it('disables the chip while a sign-in is in flight', () => {
    renderPicker({ disabled: true });
    expect(screen.getByRole('button', { name: /Signing in to/ })).toBeDisabled();
  });
});

describe('ServerPicker cloud presets', () => {
  it('opens with the effective region pressed and a cloud note', () => {
    renderPicker({ open: true });
    expect(screen.getByRole('button', { name: 'Bitwarden US' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Bitwarden EU' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('button', { name: 'Self-hosted' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByText(/Cloud presets use Bitwarden's hosted servers/)).toBeInTheDocument();
  });

  it('saves another region with a busy state, toast and callback', async () => {
    const pending = deferred<VaultStatus>();
    setServerMock.mockReturnValue(pending.promise);
    const { onSaved } = renderPicker({ open: true });

    fireEvent.click(screen.getByRole('button', { name: 'Bitwarden EU' }));
    expect(setServerMock).toHaveBeenCalledWith(CLOUD_EU_URL);
    expect(screen.getByRole('button', { name: 'Bitwarden EU' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bitwarden US' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Self-hosted' })).toBeDisabled();

    await act(async () => {
      pending.resolve(status(CLOUD_EU_URL));
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(toastSuccessMock).toHaveBeenCalledWith('Server set to vault.bitwarden.eu.')
    );
    expect(onSaved).toHaveBeenCalledWith(CLOUD_EU_URL);
  });

  it('closes without writing when the active preset is chosen again', () => {
    const { onOpenChange } = renderPicker({ open: true });
    fireEvent.click(screen.getByRole('button', { name: 'Bitwarden US' }));
    expect(setServerMock).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('switches from self-hosted to the US cloud and falls back when status has no URL', async () => {
    setServerMock.mockResolvedValue(status(null));
    const { onSaved } = renderPicker({
      open: true,
      server: server({ configured: true, url: 'https://vault.example.com' }),
    });

    expect(screen.getByRole('button', { name: 'Self-hosted' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bitwarden US' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(CLOUD_US_URL));
    expect(setServerMock).toHaveBeenCalledWith(CLOUD_US_URL);
    expect(toastSuccessMock).toHaveBeenCalledWith('Server set to vault.bitwarden.com.');
  });

  it('shows an inline error for an invalid URL and keeps the picker open', async () => {
    setServerMock.mockRejectedValue({
      code: 'CONFIG_INVALID_SERVER_URL',
      message: 'Invalid server URL',
      suggestion: 'check_server_url',
    });
    const { onSaved } = renderPicker({ open: true });

    fireEvent.click(screen.getByRole('button', { name: 'Bitwarden EU' }));

    expect(
      await screen.findByText(
        'Enter a plain http(s) server address such as https://vault.example.com'
      )
    ).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('asks to sign out when the CLI profile holds an account', async () => {
    setServerMock.mockRejectedValue({
      code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT',
      message: 'logged in',
      suggestion: 'logout_first',
    });
    renderPicker({ open: true });

    fireEvent.click(screen.getByRole('button', { name: 'Bitwarden EU' }));

    expect(
      await screen.findByText('Sign out of the current account before switching servers.')
    ).toBeInTheDocument();
  });

  it('reports unexpected save failures through the error handler', async () => {
    setServerMock.mockRejectedValue({
      code: 'INTERNAL_ERROR',
      message: 'disk full',
    });
    renderPicker({ open: true });

    fireEvent.click(screen.getByRole('button', { name: 'Bitwarden EU' }));

    await waitFor(() =>
      expect(toastErrorMock).toHaveBeenCalledWith('An internal error occurred.', {
        description: 'disk full',
      })
    );
    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Bitwarden EU' })).toBeEnabled();
  });
});

describe('ServerPicker self-hosted editor', () => {
  it('prefills a configured custom server and lets Cancel return to the presets', () => {
    renderPicker({
      open: true,
      server: server({ configured: true, url: 'https://vault.example.com' }),
    });

    const input = screen.getByLabelText('Server address');
    expect(input).toHaveValue('https://vault.example.com');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Server address')).not.toBeInTheDocument();
    expect(screen.getByText(/Cloud presets use Bitwarden's hosted servers/)).toBeInTheDocument();
  });

  it('selects self-hosted with an empty field and disables saving until text is typed', () => {
    const { input } = openSelfHosted();

    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.change(input, { target: { value: 'https://vault.example.com' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('does not probe partial input without a scheme', async () => {
    const { input } = openSelfHosted();
    fireEvent.change(input, { target: { value: 'vault.example.com' } });

    expect(screen.queryByText('Checking server…')).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(probeMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Server reachable/)).not.toBeInTheDocument();
  });

  it('live-probes a typed URL after a debounce and shows reachability', async () => {
    const pending = deferred<ServerProbe>();
    probeMock.mockReturnValue(pending.promise);
    const { input } = openSelfHosted();

    fireEvent.change(input, { target: { value: '  https://vault.example.com  ' } });
    expect(screen.getByText('Checking server…')).toBeInTheDocument();
    expect(probeMock).not.toHaveBeenCalled();

    await waitFor(() => expect(probeMock).toHaveBeenCalledWith('https://vault.example.com'));
    await act(async () => {
      pending.resolve(OK_PROBE);
      await Promise.resolve();
    });
    expect(await screen.findByText('Server reachable · 23 ms')).toBeInTheDocument();
  });

  it('reports probe responses that are reachable but not a Bitwarden endpoint', async () => {
    const { input } = openSelfHosted();

    probeMock.mockResolvedValueOnce({ ...OK_PROBE, httpStatus: null, latencyMs: 5 });
    fireEvent.change(input, { target: { value: 'https://a.example.com' } });
    expect(await screen.findByText('Server reachable · 5 ms')).toBeInTheDocument();

    probeMock.mockResolvedValueOnce({ ...OK_PROBE, httpStatus: 404 });
    fireEvent.change(input, { target: { value: 'https://b.example.com' } });
    expect(
      await screen.findByText('Server answered HTTP 404 — check the address.')
    ).toBeInTheDocument();
  });

  it('maps unreachable probe reasons and collapses unknown ones', async () => {
    const { input } = openSelfHosted();

    probeMock.mockResolvedValueOnce({ ...OK_PROBE, reachable: false, issue: 'dns' });
    fireEvent.change(input, { target: { value: 'https://a.example.com' } });
    expect(await screen.findByText('Cannot reach server: host not found')).toBeInTheDocument();

    probeMock.mockResolvedValueOnce({
      ...OK_PROBE,
      reachable: false,
      issue: 'weird' as unknown as ServerIssue,
    });
    fireEvent.change(input, { target: { value: 'https://b.example.com' } });
    expect(await screen.findByText('Cannot reach server: connection failed')).toBeInTheDocument();
  });

  it('clears the probe status when the probe request fails', async () => {
    probeMock.mockRejectedValueOnce(new Error('bridge down'));
    const { input } = openSelfHosted();

    fireEvent.change(input, { target: { value: 'https://vault.example.com' } });
    await waitFor(() => expect(probeMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Checking server…')).not.toBeInTheDocument());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('ignores probe responses that arrive after the input changed', async () => {
    const first = deferred<ServerProbe>();
    const second = deferred<ServerProbe>();
    probeMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { input } = openSelfHosted();

    fireEvent.change(input, { target: { value: 'https://a.example.com' } });
    await waitFor(() => expect(probeMock).toHaveBeenCalledTimes(1));
    fireEvent.change(input, { target: { value: 'https://b.example.com' } });
    await waitFor(() => expect(probeMock).toHaveBeenCalledTimes(2));

    await act(async () => {
      first.resolve(OK_PROBE);
      await Promise.resolve();
    });
    expect(screen.queryByText(/Server reachable/)).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'https://c.example.com' } });
    await act(async () => {
      second.reject(new Error('late failure'));
      await Promise.resolve();
    });
    expect(screen.queryByText(/Server reachable/)).not.toBeInTheDocument();
  });

  it('saves the typed address with a busy state', async () => {
    const pending = deferred<VaultStatus>();
    setServerMock.mockReturnValue(pending.promise);
    const { input, onSaved } = openSelfHosted();

    fireEvent.change(input, { target: { value: 'https://vault.example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(setServerMock).toHaveBeenCalledWith('https://vault.example.com');
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(input).toBeDisabled();

    await act(async () => {
      pending.resolve(status('https://vault.example.com'));
      await Promise.resolve();
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('https://vault.example.com'));
    expect(toastSuccessMock).toHaveBeenCalledWith('Server set to vault.example.com.');
  });

  it('submits with Enter and shows validation errors inline', async () => {
    setServerMock.mockRejectedValue({
      code: 'CONFIG_INVALID_SERVER_URL',
      message: 'bad url',
      suggestion: 'check_server_url',
    });
    const { input } = openSelfHosted();
    fireEvent.change(input, { target: { value: 'not a url' } });

    fireEvent.submit(input.closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter a plain http(s) server address such as https://vault.example.com'
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'server-url-error');

    fireEvent.change(input, { target: { value: 'https://vault.example.com' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('shows recovery guidance with the attempted URL and a retry label', () => {
    renderPicker({ open: true, guidance: true });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Bitwarden cloud rejected these credentials'
    );
    expect(screen.getByRole('alert')).toHaveTextContent(CLOUD_US_URL);
    expect(
      screen.queryByText(/Cloud presets use Bitwarden's hosted servers/)
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Self-hosted' }));
    expect(screen.getByRole('button', { name: 'Save & retry' })).toBeInTheDocument();
  });

  it('falls back to the cloud URL in the guidance when no server facts exist', () => {
    renderPicker({ open: true, guidance: true, server: null });
    expect(screen.getByRole('alert')).toHaveTextContent(CLOUD_US_URL);
  });

  it('disables the editor controls while disabled', () => {
    renderPicker({
      open: true,
      disabled: true,
      server: server({ configured: true, url: 'https://vault.example.com' }),
    });
    expect(screen.getByLabelText('Server address')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Self-hosted' })).toBeDisabled();
  });
});
