import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { updaterCheck, updaterInstall, updaterRelaunch } from '../lib/settings';
import { UpdateDialog } from './UpdateDialog';

vi.mock('../lib/settings', () => ({
  updaterCheck: vi.fn(),
  updaterInstall: vi.fn(),
  updaterRelaunch: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const checkMock = vi.mocked(updaterCheck);
const installMock = vi.mocked(updaterInstall);
const relaunchMock = vi.mocked(updaterRelaunch);
const toastErrorMock = vi.mocked(toast.error);

const update = {
  version: '1.2.0',
  current_version: '1.1.0',
  body: 'Fixes and improvements\nSecond line',
  date: '2026-12-01',
};

function renderDialog() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <UpdateDialog />
    </QueryClientProvider>
  );
  return { client, ...view };
}

beforeEach(() => {
  checkMock.mockReset();
  installMock.mockReset();
  relaunchMock.mockReset();
  toastErrorMock.mockReset();
  checkMock.mockResolvedValue(null);
  installMock.mockResolvedValue(undefined);
  relaunchMock.mockResolvedValue(undefined);
});

describe('UpdateDialog', () => {
  it('renders nothing when the app is up to date', async () => {
    const { container } = renderDialog();
    await waitFor(() => expect(checkMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the release notes and can be dismissed with Later', async () => {
    const user = userEvent.setup();
    checkMock.mockResolvedValue(update);
    renderDialog();

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Update available')).toBeInTheDocument();
    expect(
      screen.getByText('Deskwarden 1.2.0 is available. You are on 1.1.0.')
    ).toBeInTheDocument();
    expect(screen.getByText(/Fixes and improvements/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Later' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('dismisses via the close button', async () => {
    const user = userEvent.setup();
    checkMock.mockResolvedValue(update);
    renderDialog();
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('installs and relaunches while showing progress', async () => {
    const user = userEvent.setup();
    let finishInstall!: () => void;
    installMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finishInstall = resolve;
      })
    );
    checkMock.mockResolvedValue({ ...update, body: '' });
    renderDialog();

    await screen.findByRole('dialog');
    expect(screen.queryByText(/Fixes and improvements/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Download and install' }));
    expect(await screen.findByRole('button', { name: 'Installing…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();

    finishInstall();
    await waitFor(() => expect(relaunchMock).toHaveBeenCalledTimes(1));
    expect(installMock).toHaveBeenCalledTimes(1);
  });

  it('reports install failures and re-enables the dialog', async () => {
    const user = userEvent.setup();
    installMock.mockRejectedValue({ code: 'INTERNAL_ERROR', message: 'disk full' });
    checkMock.mockResolvedValue(update);
    renderDialog();

    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Download and install' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(relaunchMock).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Download and install' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Later' })).toBeEnabled();
  });

  it('stays open while installing even if the update info disappears', async () => {
    const user = userEvent.setup();
    let finishInstall!: () => void;
    installMock.mockReturnValue(
      new Promise<void>((resolve) => {
        finishInstall = resolve;
      })
    );
    checkMock.mockResolvedValue(update);
    const { client } = renderDialog();

    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Download and install' }));
    await screen.findByRole('button', { name: 'Installing…' });

    act(() => {
      client.setQueryData(['updater-check'], null);
    });
    await waitFor(() =>
      expect(screen.queryByText(/is available\. You are on/)).not.toBeInTheDocument()
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Installing…' })).toBeDisabled();

    finishInstall();
    await waitFor(() => expect(relaunchMock).toHaveBeenCalledTimes(1));
  });
});
