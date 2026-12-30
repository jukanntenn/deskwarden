import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { updaterCheck, updaterInstall, updaterRelaunch } from '../lib/settings';
import { ManualUpdateDialog } from './ManualUpdateDialog';

vi.mock('../lib/settings', () => ({
  updaterCheck: vi.fn(),
  updaterInstall: vi.fn(),
  updaterRelaunch: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const updaterCheckMock = vi.mocked(updaterCheck);
const updaterInstallMock = vi.mocked(updaterInstall);
const updaterRelaunchMock = vi.mocked(updaterRelaunch);
const toastErrorMock = vi.mocked(toast.error);
const toastSuccessMock = vi.mocked(toast.success);

const UPDATE = { version: '0.3.0', current_version: '0.2.0-alpha.6', body: 'notes', date: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  updaterCheckMock.mockReset();
  updaterInstallMock.mockReset();
  updaterRelaunchMock.mockReset();
  toastErrorMock.mockReset();
  toastSuccessMock.mockReset();
  updaterCheckMock.mockResolvedValue(null);
  updaterInstallMock.mockResolvedValue(undefined);
  updaterRelaunchMock.mockResolvedValue(undefined);
});

describe('ManualUpdateDialog', () => {
  it('does not check while closed', () => {
    render(<ManualUpdateDialog open={false} onOpenChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(updaterCheckMock).not.toHaveBeenCalled();
  });

  it('checks on open, offers the update, installs and relaunches', async () => {
    const check = deferred<typeof UPDATE | null>();
    const install = deferred<void>();
    updaterCheckMock.mockReturnValue(check.promise);
    updaterInstallMock.mockReturnValue(install.promise);

    const { rerender } = render(<ManualUpdateDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Checking for updates…')).toBeInTheDocument();

    await act(async () => {
      check.resolve(UPDATE);
      await Promise.resolve();
    });
    expect(screen.getByText('Update available')).toBeInTheDocument();
    expect(screen.getByText('notes')).toBeInTheDocument();

    // Closing and reopening while an update is pending does not re-check.
    rerender(<ManualUpdateDialog open={false} onOpenChange={vi.fn()} />);
    rerender(<ManualUpdateDialog open onOpenChange={vi.fn()} />);
    expect(updaterCheckMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Update available')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download and install' }));
    expect(screen.getByText('Installing…')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');

    await act(async () => {
      install.resolve();
      await Promise.resolve();
    });
    expect(await screen.findByText('Update installed successfully.')).toBeInTheDocument();
    expect(toastSuccessMock).toHaveBeenCalledWith('Update installed successfully.');

    fireEvent.click(screen.getByRole('button', { name: 'Relaunching…' }));
    await waitFor(() => expect(updaterRelaunchMock).toHaveBeenCalledTimes(1));
  });

  it('reports a relaunch failure through the error handler', async () => {
    updaterCheckMock.mockResolvedValue({ ...UPDATE, body: '' });
    updaterRelaunchMock.mockRejectedValue({
      code: 'INTERNAL_ERROR',
      message: 'boom',
      suggestion: 'restart_app',
    });
    render(<ManualUpdateDialog open onOpenChange={vi.fn()} />);
    await screen.findByText('Update available');
    expect(screen.queryByText('notes')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Download and install' }));
    await screen.findByText('Update installed successfully.');
    fireEvent.click(screen.getByRole('button', { name: 'Relaunching…' }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
  });

  it('reports being up to date and re-checks from both buttons', async () => {
    render(<ManualUpdateDialog open onOpenChange={vi.fn()} />);
    expect(await screen.findByText('Deskwarden is up to date.')).toBeInTheDocument();
    expect(toastSuccessMock).toHaveBeenCalledWith('Deskwarden is up to date.');

    // The secondary "Check for updates" button is visible when idle/up-to-date.
    const check = deferred<typeof UPDATE | null>();
    updaterCheckMock.mockReturnValue(check.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(screen.getByText('Checking for updates…')).toBeInTheDocument();
    await act(async () => {
      check.resolve(UPDATE);
      await Promise.resolve();
    });
    expect(await screen.findByText('Update available')).toBeInTheDocument();
  });

  it('recovers through Retry after a failed check', async () => {
    updaterCheckMock.mockRejectedValue(new Error('offline'));
    render(<ManualUpdateDialog open onOpenChange={vi.fn()} />);
    expect(await screen.findByText('Failed to check for updates.')).toBeInTheDocument();

    updaterCheckMock.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Deskwarden is up to date.')).toBeInTheDocument();
  });

  it('reports a failed install and offers Retry', async () => {
    updaterCheckMock.mockResolvedValue(UPDATE);
    updaterInstallMock.mockRejectedValue(new Error('disk full'));
    render(<ManualUpdateDialog open onOpenChange={vi.fn()} />);
    await screen.findByText('Update available');

    fireEvent.click(screen.getByRole('button', { name: 'Download and install' }));
    expect(await screen.findByText('Failed to install update.')).toBeInTheDocument();

    updaterCheckMock.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Deskwarden is up to date.')).toBeInTheDocument();
  });
});
