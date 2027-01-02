import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { vaultLogin, vaultProbeServer, vaultSetServer } from '../lib/settings';
import { LoginForm } from './LoginForm';

vi.mock('../lib/settings', () => ({
  vaultLogin: vi.fn(),
  vaultSetServer: vi.fn(),
  vaultProbeServer: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const loginMock = vi.mocked(vaultLogin);
const setServerMock = vi.mocked(vaultSetServer);
const probeMock = vi.mocked(vaultProbeServer);
const toastErrorMock = vi.mocked(toast.error);
const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

const EMAIL = 'alice@example.com';
const PASSWORD = 'Dw!E2E-Vault-2026#kQ7';
const PROVIDERS = [
  { method: 0, name: 'Authenticator' },
  { method: 1, name: 'Email' },
  { method: 2, name: 'Duo' },
  { method: 3, name: 'YubiKey' },
  { method: 9, name: 'Mystery' },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(props: Partial<Parameters<typeof LoginForm>[0]> = {}) {
  const onSuccess = vi.fn();
  const user = userEvent.setup();
  const view = render(<LoginForm onSuccess={onSuccess} {...props} />);
  return { onSuccess, user, view };
}

async function fillCredentials(user: ReturnType<typeof userEvent.setup>, email = EMAIL) {
  await user.clear(screen.getByLabelText('Email'));
  if (email) await user.type(screen.getByLabelText('Email'), email);
  const password = screen.getByLabelText('Master password');
  await user.clear(password);
  if (PASSWORD) await user.type(password, PASSWORD);
}

const challengeError = {
  code: 'VAULT_TWO_FACTOR_REQUIRED',
  message: 'Two-factor authentication required',
  context: { providers: PROVIDERS },
};

beforeEach(() => {
  loginMock.mockReset();
  setServerMock.mockReset();
  probeMock.mockReset();
  probeMock.mockResolvedValue({
    reachable: true,
    latencyMs: 18,
    httpStatus: 200,
    issue: null,
    tlsTrusted: true,
    clockSkewSeconds: 0,
  });
  toastErrorMock.mockReset();
  consoleErrorSpy.mockReset();
});

describe('LoginForm', () => {
  it('renders the credential step and prefills the default email', () => {
    setup({ defaultEmail: 'saved@example.com' });
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveValue('saved@example.com');
    expect(screen.getByLabelText('Master password')).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect(screen.getByText(/never stored by Deskwarden/)).toBeInTheDocument();
  });

  it('enables Sign in only when both credentials are present', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('Email'), EMAIL);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await user.type(screen.getByLabelText('Master password'), PASSWORD);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('validates the email format and required fields inline', async () => {
    const { user } = setup();
    await fillCredentials(user, 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-describedby', 'login-email-error');
    expect(loginMock).not.toHaveBeenCalled();

    await fillCredentials(user, '   ');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument();
    expect(loginMock).not.toHaveBeenCalled();
  });

  it('submits credentials, shows progress and reports success', async () => {
    const pending = deferred<{ status: 'loggedIn' }>();
    loginMock.mockReturnValue(pending.promise);
    const { user, onSuccess } = setup();

    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() =>
      expect(loginMock).toHaveBeenCalledWith(EMAIL, PASSWORD, undefined, undefined)
    );
    const busy = await screen.findByRole('button', { name: 'Signing in…' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');

    pending.resolve({ status: 'loggedIn' });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(EMAIL));
  });

  it('toasts authentication failures and keeps the credential form', async () => {
    loginMock.mockRejectedValue({
      code: 'VAULT_AUTH_FAILED',
      message: 'Invalid email or password',
      suggestion: 'check_credentials',
    });
    const { user, onSuccess } = setup();

    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(toastErrorMock.mock.calls[0][0]).toBe('Invalid email or password');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('enters the verification step on a 2FA challenge without an error toast', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    const { user } = setup();

    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('button', { name: 'Verify and sign in' })).toBeInTheDocument();
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(screen.getByText(EMAIL)).toBeInTheDocument();
    expect(screen.queryByLabelText('Master password')).not.toBeInTheDocument();
    expect(screen.queryByText(/never stored by Deskwarden/)).not.toBeInTheDocument();

    const providerButtons = screen.getAllByRole('button', { pressed: false });
    const labels = providerButtons.map((b) => b.textContent);
    expect(labels).toEqual(['Email', 'Duo', 'YubiKey', 'Other']);
    for (const button of screen.getAllByRole('button')) {
      if (button.getAttribute('aria-pressed') !== null) {
        expect(button.querySelector('svg')).not.toBeNull();
      }
    }
    expect(screen.getByLabelText('Verification code')).toHaveFocus();

    expect(screen.getByRole('button', { name: 'Authenticator app' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Other' })).toBeInTheDocument();
  });

  it('switches providers and only offers Send code for Email', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    const { user } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Verify and sign in' });

    expect(screen.queryByRole('button', { name: 'Send code' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Email' }));
    expect(screen.getByRole('button', { name: 'Email' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Authenticator app' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('button', { name: 'Send code' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Duo' }));
    expect(screen.getByRole('button', { name: 'Duo' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Send code' })).not.toBeInTheDocument();
  });

  it('returns to the credential step from Change', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    const { user } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Verify and sign in' });

    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('Master password')).toHaveValue(PASSWORD);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verify and sign in' })).not.toBeInTheDocument();
  });

  it('submits the chosen method and code, then signs in', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    loginMock.mockResolvedValueOnce({ status: 'loggedIn' });
    const { user, onSuccess } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Verify and sign in' });

    await user.click(screen.getByRole('button', { name: 'YubiKey' }));
    await user.type(screen.getByLabelText('Verification code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(EMAIL));
    expect(loginMock).toHaveBeenLastCalledWith(EMAIL, PASSWORD, 3, '123456');
  });

  it('sends an empty code when none was typed and shows the code-sent hint', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    loginMock.mockResolvedValueOnce({ status: 'twoFactorCodeSent', method: 0 });
    const { user, onSuccess } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Verify and sign in' });

    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByText(/requested\. Check your email/)).toBeInTheDocument();
    expect(loginMock).toHaveBeenLastCalledWith(EMAIL, PASSWORD, 0, undefined);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Verification code')).toHaveFocus();
  });

  it('keeps the picker on invalid or unavailable codes and clears the field', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    loginMock.mockRejectedValueOnce({
      code: 'VAULT_TWO_FACTOR_INVALID',
      message: 'Invalid two-factor code',
      suggestion: 'retry_totp',
    });
    const { user } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Verify and sign in' });

    await user.type(screen.getByLabelText('Verification code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(toastErrorMock.mock.calls[0][0]).toBe('Invalid two-factor code');
    expect(screen.getByLabelText('Verification code')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Verify and sign in' })).toBeInTheDocument();

    loginMock.mockRejectedValueOnce({
      code: 'VAULT_TWO_FACTOR_METHOD_UNAVAILABLE',
      message: 'Method unavailable',
      suggestion: 'choose_two_factor_method',
    });
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(2));
    expect(toastErrorMock.mock.calls[1][0]).toBe(
      'That verification method is not enabled for this account. Choose another one.'
    );
    expect(screen.getByRole('button', { name: 'Verify and sign in' })).toBeInTheDocument();
  });

  it('stays on the credential step when a challenge carries no providers', async () => {
    loginMock.mockRejectedValueOnce({
      code: 'VAULT_TWO_FACTOR_REQUIRED',
      message: 'Two-factor authentication required',
      context: null,
    });
    const { user } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(loginMock).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('Master password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verify and sign in' })).not.toBeInTheDocument();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it('requests an email code with progress and completes login', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    const pending = deferred<{ status: 'loggedIn' }>();
    loginMock.mockReturnValueOnce(pending.promise);
    const { user, onSuccess } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await user.click(await screen.findByRole('button', { name: 'Email' }));
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    expect(loginMock).toHaveBeenLastCalledWith(EMAIL, PASSWORD, 1, undefined);
    const sending = screen.getByRole('button', { name: 'Sending…' });
    expect(sending).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Verify and sign in' })).toBeDisabled();

    pending.resolve({ status: 'loggedIn' });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(EMAIL));
  });

  it('shows the code-sent hint when sending returns twoFactorCodeSent', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    loginMock.mockResolvedValueOnce({ status: 'twoFactorCodeSent', method: 1 });
    const { user } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(await screen.findByRole('button', { name: 'Email' }));
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByText(/requested\. Check your email/)).toBeInTheDocument();
    expect(loginMock).toHaveBeenLastCalledWith(EMAIL, PASSWORD, 1, undefined);
    expect(screen.getByRole('button', { name: 'Verify and sign in' })).toBeEnabled();
  });

  it('toasts failures while requesting an email code', async () => {
    loginMock.mockRejectedValueOnce(challengeError);
    loginMock.mockRejectedValueOnce({
      code: 'VAULT_TWO_FACTOR_METHOD_UNAVAILABLE',
      message: 'unavailable',
      suggestion: 'choose_two_factor_method',
    });
    const { user } = setup();
    await fillCredentials(user);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.click(await screen.findByRole('button', { name: 'Email' }));
    await user.click(screen.getByRole('button', { name: 'Send code' }));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Send code' })).toBeEnabled();
  });

  describe('unconfigured server recovery', () => {
    const unconfiguredError = {
      code: 'VAULT_SERVER_UNCONFIGURED',
      message: 'No vault server configured',
      context: { url: 'https://vault.bitwarden.com' },
      suggestion: 'set_server_url',
    };
    const unconfiguredServer = {
      configured: false,
      url: 'https://vault.bitwarden.com',
      reachable: true,
      latencyMs: 20,
      httpStatus: 200,
      issue: null,
      tlsTrusted: true,
      clockSkewSeconds: 0,
    };

    it('opens the server picker with guidance instead of toasting when no server is set', async () => {
      loginMock.mockRejectedValueOnce(unconfiguredError);
      const { user } = setup({ server: unconfiguredServer });

      await fillCredentials(user);
      await user.click(screen.getByRole('button', { name: 'Sign in' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Bitwarden cloud rejected these credentials');
      expect(alert).toHaveTextContent('sign-in went to https://vault.bitwarden.com');
      expect(toastErrorMock).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Bitwarden US' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    });

    it('saves the chosen cloud region, rechecks diagnostics and retries sign-in', async () => {
      loginMock.mockRejectedValueOnce(unconfiguredError);
      loginMock.mockResolvedValueOnce({ status: 'loggedIn' });
      setServerMock.mockResolvedValue({
        state: 'unauthenticated',
        server_url: 'https://vault.bitwarden.eu',
        user_email: null,
      });
      const onServerChanged = vi.fn();
      const { user, onSuccess } = setup({
        server: unconfiguredServer,
        onServerChanged,
      });

      await fillCredentials(user);
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      await screen.findByRole('alert');

      await user.click(screen.getByRole('button', { name: 'Bitwarden EU' }));

      await waitFor(() => expect(setServerMock).toHaveBeenCalledWith('https://vault.bitwarden.eu'));
      expect(onServerChanged).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(EMAIL));
      expect(loginMock).toHaveBeenCalledTimes(2);
      expect(loginMock).toHaveBeenLastCalledWith(EMAIL, PASSWORD, undefined, undefined);
    });

    it('saves a self-hosted address with Save & retry and retries with the typed credentials', async () => {
      loginMock.mockRejectedValueOnce(unconfiguredError);
      loginMock.mockResolvedValueOnce({ status: 'loggedIn' });
      setServerMock.mockResolvedValue({
        state: 'unauthenticated',
        server_url: 'https://vault.example.com',
        user_email: null,
      });
      const { user, onSuccess } = setup({ server: unconfiguredServer });

      await fillCredentials(user);
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      await screen.findByRole('alert');

      await user.click(screen.getByRole('button', { name: 'Self-hosted' }));
      await user.type(screen.getByLabelText('Server address'), 'https://vault.example.com');
      await user.click(screen.getByRole('button', { name: 'Save & retry' }));

      await waitFor(() => expect(setServerMock).toHaveBeenCalledWith('https://vault.example.com'));
      await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(EMAIL));
      expect(loginMock).toHaveBeenCalledTimes(2);
    });

    it('does not retry after saving when the credentials were cleared', async () => {
      loginMock.mockRejectedValueOnce(unconfiguredError);
      setServerMock.mockResolvedValue({
        state: 'unauthenticated',
        server_url: 'https://vault.bitwarden.eu',
        user_email: null,
      });
      const onServerChanged = vi.fn();
      const { user } = setup({ server: unconfiguredServer, onServerChanged });

      await fillCredentials(user);
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      await screen.findByRole('alert');

      await user.clear(screen.getByLabelText('Email'));
      await user.click(screen.getByRole('button', { name: 'Bitwarden EU' }));

      await waitFor(() => expect(onServerChanged).toHaveBeenCalledTimes(1));
      expect(setServerMock).toHaveBeenCalledWith('https://vault.bitwarden.eu');
      expect(loginMock).toHaveBeenCalledTimes(1);
    });

    it('saves a server without retrying when the picker was opened manually', async () => {
      setServerMock.mockResolvedValue({
        state: 'unauthenticated',
        server_url: 'https://vault.bitwarden.eu',
        user_email: null,
      });
      const { user } = setup({ server: unconfiguredServer });

      await user.click(screen.getByRole('button', { name: /Signing in to/ }));
      await user.click(await screen.findByRole('button', { name: 'Bitwarden EU' }));

      await waitFor(() => expect(setServerMock).toHaveBeenCalledWith('https://vault.bitwarden.eu'));
      expect(loginMock).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});
