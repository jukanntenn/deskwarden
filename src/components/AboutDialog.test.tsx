import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { updaterCheck, getAppVersion } from '../lib/settings';
import { AboutDialog } from './AboutDialog';

vi.mock('../lib/settings', () => ({
  updaterCheck: vi.fn(),
  getAppVersion: vi.fn(),
}));

const getAppVersionMock = vi.mocked(getAppVersion);
const updaterCheckMock = vi.mocked(updaterCheck);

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
  getAppVersionMock.mockReset();
  updaterCheckMock.mockReset();
  getAppVersionMock.mockResolvedValue('0.2.0-alpha.6');
  updaterCheckMock.mockResolvedValue(null);
});

describe('AboutDialog', () => {
  it('stays unmounted while closed and skips the version lookup', () => {
    render(<AboutDialog open={false} onOpenChange={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(getAppVersionMock).not.toHaveBeenCalled();
  });

  it('loads the app version once per opening and shows it next to the brand', async () => {
    const version = deferred<string>();
    getAppVersionMock.mockReturnValue(version.promise);
    const { rerender } = render(<AboutDialog open onOpenChange={vi.fn()} />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('About Deskwarden')).toBeInTheDocument();
    expect(screen.getByText('Deskwarden')).toBeInTheDocument();
    expect(screen.queryByText(/^v/)).not.toBeInTheDocument();

    await act(async () => {
      version.resolve('0.2.0-alpha.6');
      await Promise.resolve();
    });
    expect(screen.getByText('v0.2.0-alpha.6')).toBeInTheDocument();

    // Re-rendering with the version already loaded does not refetch.
    rerender(<AboutDialog open onOpenChange={vi.fn()} />);
    expect(getAppVersionMock).toHaveBeenCalledTimes(1);
  });

  it('ignores version lookups that fail or resolve after unmount', async () => {
    getAppVersionMock.mockRejectedValueOnce(new Error('bridge offline'));
    const { unmount } = render(<AboutDialog open onOpenChange={vi.fn()} />);
    await waitFor(() => expect(getAppVersionMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/^v/)).not.toBeInTheDocument();
    unmount();

    const pending = deferred<string>();
    getAppVersionMock.mockReturnValue(pending.promise);
    const second = render(<AboutDialog open onOpenChange={vi.fn()} />);
    second.unmount();
    await act(async () => {
      pending.resolve('9.9.9');
      await Promise.resolve();
    });
    expect(screen.queryByText('v9.9.9')).not.toBeInTheDocument();
  });

  it('announces an available update and closes the dialog', async () => {
    updaterCheckMock.mockResolvedValue({
      version: '0.3.0',
      current_version: '0.2.0-alpha.6',
      body: 'notes',
      date: null,
    });
    const onOpenChange = vi.fn();
    render(<AboutDialog open onOpenChange={onOpenChange} />);
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText('Update available')).toBeInTheDocument();
    expect(
      screen.getByText('Deskwarden 0.3.0 is available. You are on 0.2.0-alpha.6.')
    ).toBeInTheDocument();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('stays open when no update is available', async () => {
    const onOpenChange = vi.fn();
    render(<AboutDialog open onOpenChange={onOpenChange} />);
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    await waitFor(() => expect(updaterCheckMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Update available')).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('swallows update-check failures', async () => {
    updaterCheckMock.mockRejectedValue(new Error('offline'));
    const onOpenChange = vi.fn();
    render(<AboutDialog open onOpenChange={onOpenChange} />);
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    await waitFor(() => expect(updaterCheckMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Update available')).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('opens the GitHub repository in an external window', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<AboutDialog open onOpenChange={vi.fn()} />);
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'GitHub' }));
    expect(openSpy).toHaveBeenCalledWith('https://github.com/jukanntenn/deskwarden', '_blank');
    openSpy.mockRestore();
  });
});
