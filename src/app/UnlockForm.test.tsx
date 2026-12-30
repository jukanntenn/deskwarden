import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { vaultLogout, vaultUnlock } from '../lib/settings';
import { UnlockForm } from './UnlockForm';

vi.mock('../lib/settings', () => ({ vaultUnlock: vi.fn(), vaultLogout: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const unlockMock = vi.mocked(vaultUnlock);
const logoutMock = vi.mocked(vaultLogout);
const toastErrorMock = vi.mocked(toast.error);
const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(email: string | null | undefined = 'alice@example.com') {
  const onSuccess = vi.fn();
  const onSignedOut = vi.fn();
  const user = userEvent.setup();
  render(<UnlockForm email={email} onSuccess={onSuccess} onSignedOut={onSignedOut} />);
  return { onSuccess, onSignedOut, user };
}

beforeEach(() => {
  unlockMock.mockReset();
  logoutMock.mockReset();
  toastErrorMock.mockReset();
  consoleErrorSpy.mockReset();
});

describe('UnlockForm', () => {
  it('renders the account chip, autofocused password field and sign-out action', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Unlock your vault' })).toBeInTheDocument();
    expect(screen.getByText('Signed in as alice@example.com')).toBeInTheDocument();
    const password = screen.getByLabelText('Master password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Unlock vault' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });

  it('omits the account chip when no email is known', () => {
    setup(null);
    expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument();
  });

  it('validates that the master password is present', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Unlock vault' }));

    expect(await screen.findByText('Enter your master password.')).toBeInTheDocument();
    expect(screen.getByLabelText('Master password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Master password')).toHaveAttribute(
      'aria-describedby',
      'unlock-password-error'
    );
    expect(unlockMock).not.toHaveBeenCalled();
  });

  it('unlocks with progress feedback and reports success', async () => {
    const pending = deferred<void>();
    unlockMock.mockReturnValue(pending.promise);
    const { user, onSuccess } = setup();

    await user.type(screen.getByLabelText('Master password'), 'master-pass');
    await user.click(screen.getByRole('button', { name: 'Unlock vault' }));

    expect(unlockMock).toHaveBeenCalledWith('master-pass');
    expect(screen.getByRole('button', { name: 'Unlocking…' })).toBeDisabled();
    expect(screen.getByText(/Decrypting and syncing/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeDisabled();

    pending.resolve();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('toasts unlock failures and restores the form', async () => {
    unlockMock.mockRejectedValue({
      code: 'VAULT_AUTH_FAILED',
      message: 'Invalid email or password',
      suggestion: 'check_credentials',
    });
    const { user, onSuccess } = setup();

    await user.type(screen.getByLabelText('Master password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Unlock vault' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(toastErrorMock.mock.calls[0][0]).toBe('Invalid email or password');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Unlock vault' })).toBeEnabled();
    expect(screen.queryByText(/Decrypting and syncing/)).not.toBeInTheDocument();
  });

  it('signs out with progress feedback and reports success', async () => {
    const pending = deferred<void>();
    logoutMock.mockReturnValue(pending.promise);
    const { user, onSignedOut } = setup();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    const busy = screen.getByRole('button', { name: 'Signing out…' });
    expect(busy).toBeDisabled();
    expect(logoutMock).toHaveBeenCalledTimes(1);

    pending.resolve();
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledTimes(1));
  });

  it('toasts sign-out failures and restores the button', async () => {
    logoutMock.mockRejectedValue({ code: 'INTERNAL_ERROR', message: 'nope' });
    const { user, onSignedOut } = setup();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(onSignedOut).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });
});
