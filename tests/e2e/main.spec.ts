import { expect, test, type Page } from '@playwright/test';

import { bridge, expectNoVerticalScroll, PASSWORD } from './helpers';
import { installTauriMock, type InstallOptions } from './tauri-mock';

const EMAIL = 'alice@example.com';
const UPDATE = {
  version: '1.2.0',
  current_version: '1.1.0',
  body: 'Fixes and improvements\nSecond line',
  date: '2026-12-01',
};
const PROVIDERS = [
  { method: 0, name: 'Authenticator' },
  { method: 1, name: 'Email' },
  { method: 2, name: 'Duo' },
  { method: 3, name: 'YubiKey' },
];

async function gotoApp(page: Page, options: InstallOptions = {}) {
  await installTauriMock(page, { settings: { theme: 'light' }, ...options });
  await page.goto('/');
}

async function gotoLogin(page: Page, options: InstallOptions = {}) {
  await gotoApp(page, { vaultState: 'unauthenticated', ...options });
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
}

async function gotoUnlocked(page: Page, settings: Record<string, unknown> = {}) {
  await gotoApp(page, {
    vaultState: 'unlocked',
    userEmail: EMAIL,
    settings: { theme: 'light', ...settings },
  });
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
}

async function fillLogin(page: Page, email = EMAIL, password = PASSWORD) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Master password', { exact: true }).fill(password);
}

test.describe('Boot and routing', () => {
  test('shows the loading screen, then the login screen without scrollbars', async ({ page }) => {
    await gotoApp(page, { vaultState: 'unauthenticated', delays: { vault_status: 500 } });

    await expect(page.getByRole('status', { name: 'Loading…' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();

    const header = page.locator('header');
    await expect(header).toContainText('Deskwarden');
    await expect(header).toContainText('Bitwarden quick-fill');
    await expect(header).toContainText('Signed out');
    await expect(page.getByRole('combobox', { name: 'Color theme' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Language' })).toBeVisible();
    await expectNoVerticalScroll(page);
  });

  test('routes a locked vault to the unlock screen', async ({ page }) => {
    await gotoApp(page, { vaultState: 'locked', userEmail: EMAIL });

    await expect(page.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible();
    await expect(page.getByText(`Signed in as ${EMAIL}`)).toBeVisible();
    await expect(page.locator('header')).toContainText('Locked');
    await expectNoVerticalScroll(page);
  });

  test('routes an unlocked vault to settings', async ({ page }) => {
    await gotoUnlocked(page);

    await expect(page.locator('header')).toContainText('Unlocked');
    await expect(page.getByText(EMAIL, { exact: true })).toBeVisible();
    await expect(page.getByText('Unlocked', { exact: true })).toHaveCount(2);
    await expectNoVerticalScroll(page);
  });

  test('follows vault state events emitted by the backend', async ({ page }) => {
    await gotoUnlocked(page);

    await bridge(page).emit('vault:state-changed', { state: 'locked' });
    await expect(page.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible();
    await expect(page.getByText(`Signed in as ${EMAIL}`)).toBeVisible();

    await bridge(page).emit('vault:state-changed', { state: 'unlocked' });
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    await bridge(page).emit('vault:state-changed', { state: 'unauthenticated' });
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Signed out');
  });
});

test.describe('Login', () => {
  test('toggles master password visibility', async ({ page }) => {
    await gotoLogin(page);

    const password = page.getByLabel('Master password', { exact: true });
    await expect(password).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(password).toHaveAttribute('type', 'password');
  });

  test('keeps Sign in disabled until both fields are filled', async ({ page }) => {
    await gotoLogin(page);
    const submit = page.getByRole('button', { name: 'Sign in' });
    await expect(submit).toBeDisabled();
    await page.getByLabel('Email').fill(EMAIL);
    await expect(submit).toBeDisabled();
    await page.getByLabel('Master password', { exact: true }).fill(PASSWORD);
    await expect(submit).toBeEnabled();
  });

  test('validates the email format inline without calling the backend', async ({ page }) => {
    await gotoLogin(page);
    await fillLogin(page, 'not-an-email');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(await bridge(page).getCalls('vault_login')).toHaveLength(0);
    await expectNoVerticalScroll(page);
  });

  test('signs in, lands on settings and remembers the account', async ({ page }) => {
    await gotoLogin(page);
    await fillLogin(page);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Unlocked');
    await expect(page.getByText(EMAIL, { exact: true })).toBeVisible();
    expect(await bridge(page).getCalls('vault_login')).toEqual([
      { email: EMAIL, password: PASSWORD, method: null, code: null },
    ]);
    await expect.poll(() => bridge(page).settings()).toMatchObject({ last_email: EMAIL });
    await expectNoVerticalScroll(page);
  });

  test('rejects wrong credentials with a toast and keeps the form', async ({ page }) => {
    await gotoLogin(page);
    await fillLogin(page, EMAIL, 'wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByText('Invalid email or password').first()).toBeVisible();
    await expect(page.getByText(/Check your credentials and retry\./).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    await expect(page.getByLabel('Master password', { exact: true })).toHaveValue('wrong-password');
  });
});

test.describe('Server selection on login', () => {
  const serverChip = (page: Page) => page.getByRole('button', { name: /Signing in to/ });

  test('shows the effective server and opens and closes the inline picker', async ({ page }) => {
    await gotoLogin(page);

    await expect(serverChip(page)).toContainText('Signing in to vault.bitwarden.com');
    await expect(serverChip(page)).toContainText('Bitwarden cloud');
    await expect(serverChip(page)).toHaveAttribute('aria-expanded', 'false');
    await expectNoVerticalScroll(page);

    await serverChip(page).click();
    const group = page.getByRole('group', { name: 'Vault server' });
    await expect(group).toBeVisible();
    await expect(serverChip(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: 'Bitwarden US' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByRole('button', { name: 'Bitwarden EU' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await expect(page.getByRole('button', { name: 'Self-hosted' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await expect(page.getByText(/Cloud presets use Bitwarden/)).toBeVisible();
    await expectNoVerticalScroll(page);

    await serverChip(page).click();
    await expect(group).toHaveCount(0);
    await expect(page.getByText(/never stored by Deskwarden/)).toBeVisible();
  });

  test('switches to Bitwarden EU and persists the server that the chip reports', async ({
    page,
  }) => {
    await gotoLogin(page);
    await serverChip(page).click();
    await page.getByRole('button', { name: 'Bitwarden EU' }).click();

    await expect(page.getByText('Server set to vault.bitwarden.eu.').first()).toBeVisible();
    expect(await bridge(page).getCalls('vault_set_server')).toEqual([
      { url: 'https://vault.bitwarden.eu' },
    ]);
    await expect(serverChip(page)).toContainText('vault.bitwarden.eu');
    await expect(serverChip(page)).toContainText('Bitwarden cloud EU');
    await expect(page.getByRole('group', { name: 'Vault server' })).toHaveCount(0);
    await expectNoVerticalScroll(page);
  });

  test('live-probes a self-hosted address and saves it with Enter', async ({ page }) => {
    await gotoLogin(page, {
      probeResults: {
        'https://vault.example.com': {
          reachable: true,
          latencyMs: 42,
          httpStatus: 200,
          issue: null,
          tlsTrusted: true,
          clockSkewSeconds: 0,
        },
      },
    });

    await serverChip(page).click();
    await page.getByRole('button', { name: 'Self-hosted' }).click();
    await page.getByLabel('Server address').fill('https://vault.example.com');

    await expect(page.getByText('Server reachable · 42 ms')).toBeVisible();
    expect(await bridge(page).getCalls('vault_probe_server')).toEqual([
      { url: 'https://vault.example.com' },
    ]);
    await expectNoVerticalScroll(page);

    await page.getByLabel('Server address').press('Enter');
    await expect(page.getByText('Server set to vault.example.com.').first()).toBeVisible();
    expect(await bridge(page).getCalls('vault_set_server')).toEqual([
      { url: 'https://vault.example.com' },
    ]);
    await expect(serverChip(page)).toContainText('vault.example.com');
    await expect(serverChip(page)).toContainText('Self-hosted');
    await expectNoVerticalScroll(page);
  });

  test('reports unreachable and non-Bitwarden probe results inline', async ({ page }) => {
    await gotoLogin(page, {
      probeResults: {
        'https://down.example.com': {
          reachable: false,
          latencyMs: 0,
          httpStatus: null,
          issue: 'refused',
          tlsTrusted: null,
          clockSkewSeconds: null,
        },
        'https://proxy.example.com': {
          reachable: true,
          latencyMs: 12,
          httpStatus: 502,
          issue: null,
          tlsTrusted: true,
          clockSkewSeconds: 0,
        },
      },
    });

    await serverChip(page).click();
    await page.getByRole('button', { name: 'Self-hosted' }).click();
    const address = page.getByLabel('Server address');

    await address.fill('https://down.example.com');
    await expect(page.getByText('Cannot reach server: connection refused')).toBeVisible();

    await address.fill('https://proxy.example.com');
    await expect(page.getByText('Server answered HTTP 502 — check the address.')).toBeVisible();
    await expect(page.getByText('Server reachable · 42 ms')).toHaveCount(0);
  });

  test('rejects a malformed address inline and keeps the editor open', async ({ page }) => {
    await gotoLogin(page);
    await serverChip(page).click();
    await page.getByRole('button', { name: 'Self-hosted' }).click();
    const address = page.getByLabel('Server address');
    await address.fill('vault.example.com');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect(
      page.getByText('Enter a plain http(s) server address such as https://vault.example.com')
    ).toBeVisible();
    await expect(address).toHaveAttribute('aria-invalid', 'true');
    expect(await bridge(page).getCalls('vault_set_server')).toEqual([{ url: 'vault.example.com' }]);
    await expect(page.getByRole('group', { name: 'Vault server' })).toBeVisible();

    // A Cancel returns to the presets; picking the active region folds it away.
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Bitwarden US' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByRole('button', { name: 'Bitwarden US' }).click();
    await expect(page.getByRole('group', { name: 'Vault server' })).toHaveCount(0);
    expect(await bridge(page).getCalls('vault_set_server')).toHaveLength(1);
  });

  test('shows the logout requirement inline when the server cannot be switched', async ({
    page,
  }) => {
    await gotoLogin(page, {
      serverChangeError: {
        code: 'VAULT_SERVER_CHANGE_NEEDS_LOGOUT',
        message: 'Sign out before changing the server address',
        suggestion: 'logout_first',
      },
    });
    await serverChip(page).click();
    await page.getByRole('button', { name: 'Bitwarden EU' }).click();

    await expect(
      page.getByText('Sign out of the current account before switching servers.')
    ).toBeVisible();
    await expect(serverChip(page)).toContainText('vault.bitwarden.com');
  });

  test('recovers from an unconfigured server: guides, saves and retries sign-in', async ({
    page,
  }) => {
    await gotoLogin(page, { accountServerUrl: 'https://vault.example.com' });
    await fillLogin(page);
    await page.getByRole('button', { name: 'Sign in' }).click();

    const guidance = page.getByRole('alert').filter({
      hasText: 'Bitwarden cloud rejected these credentials',
    });
    await expect(guidance).toBeVisible();
    await expect(guidance).toContainText('sign-in went to https://vault.bitwarden.com');
    await expect(page.getByText('Invalid email or password')).toHaveCount(0);
    await expectNoVerticalScroll(page);

    await page.getByRole('button', { name: 'Self-hosted' }).click();
    await page.getByLabel('Server address').fill('https://vault.example.com');
    await expect(page.getByText('Server reachable · 23 ms')).toBeVisible();
    await expectNoVerticalScroll(page);

    await page.getByRole('button', { name: 'Save & retry' }).click();

    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Unlocked');
    expect(await bridge(page).getCalls('vault_set_server')).toEqual([
      { url: 'https://vault.example.com' },
    ]);
    const logins = await bridge(page).getCalls('vault_login');
    expect(logins).toHaveLength(2);
    expect(logins[0]).toEqual({ email: EMAIL, password: PASSWORD, method: null, code: null });
    expect(logins[1]).toEqual({ email: EMAIL, password: PASSWORD, method: null, code: null });
    await expectNoVerticalScroll(page);
  });

  test('recovers with a cloud region preset and retries sign-in', async ({ page }) => {
    await gotoLogin(page, { accountServerUrl: 'https://vault.bitwarden.eu' });
    await fillLogin(page);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toContainText(
      'Bitwarden cloud rejected these credentials'
    );
    await page.getByRole('button', { name: 'Bitwarden EU' }).click();

    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(await bridge(page).getCalls('vault_set_server')).toEqual([
      { url: 'https://vault.bitwarden.eu' },
    ]);
    expect(await bridge(page).getCalls('vault_login')).toHaveLength(2);
  });
});

test.describe('Two-factor login', () => {
  async function gotoTwoFactor(page: Page, options: InstallOptions = {}) {
    await gotoLogin(page, { twoFactor: true, providers: PROVIDERS, ...options });
    await fillLogin(page);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('button', { name: 'Verify and sign in' })).toBeVisible();
  }

  test('enters the verification step, rejects an invalid code and accepts a valid one', async ({
    page,
  }) => {
    await gotoTwoFactor(page);

    await expect(page.getByLabel('Verification code')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Authenticator app' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByText(EMAIL, { exact: true })).toBeVisible();
    await expect(page.getByText('Two-factor authentication required')).toHaveCount(0);
    await expect(page.getByText(/never stored by Deskwarden/)).toHaveCount(0);
    await expectNoVerticalScroll(page);

    await page.getByLabel('Verification code').fill('000000');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByText('Invalid two-factor code').first()).toBeVisible();
    await expect(page.getByLabel('Verification code')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Verify and sign in' })).toBeVisible();

    await page.getByLabel('Verification code').fill('123456');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    const calls = await bridge(page).getCalls('vault_login');
    expect(calls[0]).toEqual({ email: EMAIL, password: PASSWORD, method: null, code: null });
    expect(calls.at(-1)).toEqual({
      email: EMAIL,
      password: PASSWORD,
      method: 0,
      code: '123456',
    });
  });

  test('switches methods, sends an email code and verifies it', async ({ page }) => {
    await gotoTwoFactor(page);

    await expect(page.getByRole('button', { name: 'Send code' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Duo' }).click();
    await expect(page.getByRole('button', { name: 'Duo' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Authenticator app' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    await expect(page.getByRole('button', { name: 'Send code' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Email' }).click();
    await expect(page.getByRole('button', { name: 'Email' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(
      page.getByText('A verification code has been requested. Check your email for it.')
    ).toBeVisible();

    await page.getByLabel('Verification code').fill('654321');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    const calls = await bridge(page).getCalls('vault_login');
    expect(calls.map((call) => [call.method, call.code])).toEqual([
      [null, null],
      [1, null],
      [1, '654321'],
    ]);
  });

  test('requests an email code when verifying the Email method without a code', async ({
    page,
  }) => {
    await gotoTwoFactor(page);

    await page.getByRole('button', { name: 'Email' }).click();
    await page.getByRole('button', { name: 'Verify and sign in' }).click();

    await expect(
      page.getByText('A verification code has been requested. Check your email for it.')
    ).toBeVisible();
    await expect(page.getByLabel('Verification code')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Verify and sign in' })).toBeVisible();

    const calls = await bridge(page).getCalls('vault_login');
    expect(calls.at(-1)).toEqual({ email: EMAIL, password: PASSWORD, method: 1, code: null });
  });

  test('returns to the credentials step from Change', async ({ page }) => {
    await gotoTwoFactor(page);

    await page.getByRole('button', { name: 'Change' }).click();

    await expect(page.getByRole('button', { name: 'Verify and sign in' })).toHaveCount(0);
    await expect(page.getByLabel('Master password', { exact: true })).toHaveValue(PASSWORD);
    await expect(page.getByLabel('Email')).toHaveValue(EMAIL);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
});

test.describe('Unlock', () => {
  test('rejects a wrong master password and unlocks with the right one', async ({ page }) => {
    await gotoApp(page, { vaultState: 'locked', userEmail: EMAIL });

    const password = page.getByLabel('Master password', { exact: true });
    await expect(password).toBeFocused();
    await password.fill('wrong-password');
    await page.getByRole('button', { name: 'Unlock vault' }).click();

    await expect(page.getByText(/Check your credentials and retry\./).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible();

    await password.fill(PASSWORD);
    await page.getByRole('button', { name: 'Unlock vault' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Unlocked');
  });

  test('signs out from the unlock screen', async ({ page }) => {
    await gotoApp(page, { vaultState: 'locked', userEmail: EMAIL });

    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Signed out');
    expect(await bridge(page).getCalls('vault_logout')).toHaveLength(1);
  });
});

test.describe('Settings', () => {
  test('syncs the vault and confirms with a toast', async ({ page }) => {
    await gotoUnlocked(page);

    await page.getByRole('button', { name: 'Sync now' }).click();

    await expect(page.getByText('Vault synced.')).toBeVisible();
    expect(await bridge(page).getCalls('vault_sync')).toHaveLength(1);
  });

  test('locks the vault and returns to the unlock screen', async ({ page }) => {
    await gotoUnlocked(page);

    await page.getByRole('button', { name: 'Lock vault' }).click();

    await expect(page.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible();
    await expect(page.getByText(`Signed in as ${EMAIL}`)).toBeVisible();
    await expect(page.locator('header')).toContainText('Locked');
    await expectNoVerticalScroll(page);
  });

  test('signs out and returns to the login screen', async ({ page }) => {
    await gotoUnlocked(page);

    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.locator('header')).toContainText('Signed out');
    expect(await bridge(page).getCalls('vault_logout')).toHaveLength(1);
  });

  test('saves the hotkey with Enter and shows the Saved indicator', async ({ page }) => {
    await gotoUnlocked(page);

    const input = page.getByLabel('Overlay hotkey');
    await expect(input).toHaveValue('Ctrl+Alt+\\');
    await input.fill('Ctrl+Shift+K');
    await input.press('Enter');

    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await expect.poll(() => bridge(page).settings()).toMatchObject({ hotkey: 'Ctrl+Shift+K' });
    await expect(input).toHaveValue('Ctrl+Shift+K');
  });

  test('rejects an invalid hotkey and restores the previous one', async ({ page }) => {
    await gotoUnlocked(page);

    const input = page.getByLabel('Overlay hotkey');
    await input.fill('bogus');
    await input.blur();

    await expect(
      page.getByText("That shortcut isn't valid. Use a combination like Ctrl+Alt+\\.").first()
    ).toBeVisible();
    await expect(input).toHaveValue('Ctrl+Alt+\\');
    await expect.poll(() => bridge(page).settings()).toMatchObject({ hotkey: 'Ctrl+Alt+\\' });
  });

  test('persists the default autofill action and the auto-lock preference', async ({ page }) => {
    await gotoUnlocked(page);

    const action = page.getByRole('combobox', { name: 'Default autofill action' });
    await action.click();
    await page.getByRole('option', { name: 'Password only' }).click();
    await expect(action).toContainText('Password only');
    await expect
      .poll(() => bridge(page).settings())
      .toMatchObject({
        autofill_default_action: 'password',
      });

    const lock = page.getByRole('combobox', { name: 'Auto-lock' });
    await lock.click();
    await page.getByRole('option', { name: 'On idle' }).click();
    await expect(lock).toContainText('On idle');
    await expect.poll(() => bridge(page).settings()).toMatchObject({ auto_lock: 'on_idle' });
    await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  });

  test('falls back to safe defaults when settings cannot be loaded', async ({ page }) => {
    await gotoApp(page, {
      vaultState: 'unlocked',
      userEmail: EMAIL,
      settingsGetError: { code: 'CONFIG_SAVE_FAILED', message: 'settings store unavailable' },
    });

    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByText('Failed to save settings.').first()).toBeVisible();
    await expect(page.getByLabel('Overlay hotkey')).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'Default autofill action' })).toContainText(
      'Username + Tab + Password'
    );
    await expect(page.getByRole('combobox', { name: 'Auto-lock' })).toContainText('When app exits');
  });
});

test.describe('Header preferences', () => {
  test('switches between light, dark and system themes from the header', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoUnlocked(page);

    const themeSelect = page.getByRole('combobox', { name: 'Color theme' });
    await expect(themeSelect).toContainText('Light');
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    await themeSelect.click();
    const options = page.getByRole('option');
    await expect(options).toHaveText(['Light', 'Dark', 'System']);
    for (const option of await options.all()) {
      expect(await option.locator('svg').count()).toBeGreaterThanOrEqual(1);
    }
    await page.getByRole('option', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => bridge(page).settings()).toMatchObject({ theme: 'dark' });

    // An explicit theme wins over OS colour-scheme changes.
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);

    await themeSelect.click();
    await page.getByRole('option', { name: 'System' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect.poll(() => bridge(page).settings()).toMatchObject({ theme: 'system' });

    // System follows live OS changes.
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    await themeSelect.click();
    await page.getByRole('option', { name: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect.poll(() => bridge(page).settings()).toMatchObject({ theme: 'light' });
    await expect(themeSelect).toContainText('Light');
  });

  test('restores a stored dark theme on boot', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoUnlocked(page, { theme: 'dark' });

    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByRole('combobox', { name: 'Color theme' })).toContainText('Dark');
  });

  test('switches the language from the header only and persists it', async ({ page }) => {
    await gotoUnlocked(page);

    const language = page.getByRole('combobox', { name: 'Language' });
    await expect(language).toHaveCount(1);
    await expect(page.locator('header').getByRole('combobox')).toHaveCount(2);
    await expect(page.locator('main').getByRole('combobox')).toHaveCount(2);
    await expect(page.locator('main').getByRole('combobox', { name: 'Language' })).toHaveCount(0);

    await language.click();
    await page.getByRole('option', { name: '中文' }).click();

    await expect(page.getByRole('heading', { name: '设置' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '语言' })).toContainText('中文');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    await expect(page.getByRole('combobox', { name: '主题' })).toBeVisible();
    await expect(page.locator('main').getByRole('combobox')).toHaveCount(2);
    await expect.poll(() => bridge(page).settings()).toMatchObject({ language: 'zh' });
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('deskwarden-lang')))
      .toBe('zh');
    await expectNoVerticalScroll(page);
  });

  test('restores the stored language on boot', async ({ page }) => {
    await gotoApp(page, {
      vaultState: 'unlocked',
      userEmail: EMAIL,
      settings: { theme: 'light', language: 'zh' },
    });

    await expect(page.getByRole('heading', { name: '设置' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    await expect(page.getByRole('combobox', { name: '语言' })).toContainText('中文');
    await expect(page.locator('header')).toContainText('已解锁');
  });
});

test.describe('Update dialog', () => {
  test('shows an available update and dismisses it with Later', async ({ page }) => {
    await gotoApp(page, { vaultState: 'unauthenticated', updaterUpdate: UPDATE });

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Update available' })).toBeVisible();
    await expect(
      dialog.getByText('Deskwarden 1.2.0 is available. You are on 1.1.0.')
    ).toBeVisible();
    await expect(dialog.getByText(/Fixes and improvements/)).toBeVisible();

    await dialog.getByRole('button', { name: 'Later' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('closes the update dialog with the close button', async ({ page }) => {
    await gotoApp(page, { vaultState: 'unauthenticated', updaterUpdate: UPDATE });

    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('downloads and installs an update with progress', async ({ page }) => {
    await gotoApp(page, {
      vaultState: 'unauthenticated',
      updaterUpdate: UPDATE,
      delays: { updater_install: 400 },
    });

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Download and install' }).click();

    await expect(dialog.getByRole('button', { name: 'Installing…' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Later' })).toBeDisabled();
    expect(await bridge(page).getCalls('updater_install')).toHaveLength(1);
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('updater_relaunch')
          .then((c) => c.length)
      )
      .toBe(1);
  });

  test('reports install failures and re-enables the dialog', async ({ page }) => {
    await gotoApp(page, {
      vaultState: 'unauthenticated',
      updaterUpdate: UPDATE,
      installError: { code: 'INTERNAL_ERROR', message: 'disk full' },
    });

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Download and install' }).click();

    await expect(page.getByText('An internal error occurred.').first()).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Download and install' })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: 'Later' })).toBeEnabled();
    expect(await bridge(page).getCalls('updater_relaunch')).toHaveLength(0);
  });
});

test.describe('Environment diagnostics', () => {
  const MISSING_CLI = {
    cli: {
      found: false,
      path: null,
      kind: null,
      version: null,
      nodeOnPath: false,
      installTools: { node: true, npm: true, winget: true, choco: false },
      searchedPaths: ['C:////Program Files\\Bitwarden', 'C:////Tools'],
    },
    status: null,
    statusError: null,
    server: null,
    caCert: null,
  };

  test('opens the environment check from login, retests and closes', async ({ page }) => {
    await gotoLogin(page);
    const bar = page.getByRole('button', { name: 'Environment check' });
    await expect(bar).toBeVisible();
    await expectNoVerticalScroll(page);

    const before = await bridge(page).getCalls('vault_diagnose');
    expect(before.length).toBeGreaterThanOrEqual(1);

    await bar.click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: 'Environment check', level: 2 })
    ).toBeVisible();
    await expect(dialog.getByText('bw 2026.11.2 · installed via Official download')).toBeVisible();
    await expect(
      dialog.getByText(/Not configured — the CLI defaults to Bitwarden cloud/)
    ).toBeVisible();
    await expect(dialog.getByText('reachable · 18 ms')).toBeVisible();
    await expect(dialog.getByText('certificate trusted')).toBeVisible();
    await expect(dialog.getByText('clock in sync (0 s)')).toBeVisible();

    await dialog.getByRole('button', { name: 'Check again' }).click();
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('vault_diagnose')
          .then((calls) => calls.length)
      )
      .toBeGreaterThan(before.length);

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('changes the server address and refreshes the vault status', async ({ page }) => {
    await gotoLogin(page);
    const statusBefore = (await bridge(page).getCalls('vault_status')).length;

    await page.getByRole('button', { name: 'Environment check' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Set server address' }).click();
    await dialog.getByRole('textbox').fill('https://vault.example.com');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByText('Server address saved.').first()).toBeVisible();
    expect(await bridge(page).getCalls('vault_set_server')).toEqual([
      { url: 'https://vault.example.com' },
    ]);
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('vault_status')
          .then((calls) => calls.length)
      )
      .toBeGreaterThan(statusBefore);
    await expect(dialog.getByText('https://vault.example.com')).toBeVisible();
  });

  test('guides installing a missing CLI and rechecks after installing', async ({ page }) => {
    await gotoLogin(page, { diagnosis: MISSING_CLI });
    await page.getByRole('button', { name: 'Environment check' }).click();
    const dialog = page.getByRole('dialog');

    await expect(
      dialog.getByText(
        'not found — Deskwarden drives the official bw CLI and cannot work without it'
      )
    ).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Install the Bitwarden CLI' })).toBeVisible();
    await expect(dialog.getByText('Recommended for this machine')).toBeVisible();
    await expect(dialog.getByText('npm install -g @bitwarden/cli')).toBeVisible();

    const before = (await bridge(page).getCalls('vault_diagnose')).length;
    await dialog.getByRole('button', { name: 'Copy' }).first().click();
    await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();

    await dialog.getByText('Searched locations and custom path').click();
    await expect(dialog.getByText(/DESKWARDEN_BW_PATH/)).toBeVisible();

    await dialog.getByRole('button', { name: 'I installed it — check again' }).click();
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('vault_diagnose')
          .then((calls) => calls.length)
      )
      .toBeGreaterThan(before);
  });

  test('opens the environment check from settings and toggles the install guide', async ({
    page,
  }) => {
    await gotoApp(page, {
      vaultState: 'unlocked',
      userEmail: EMAIL,
      settings: { theme: 'light' },
      diagnosis: MISSING_CLI,
    });
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await page.getByRole('button', { name: 'Environment check' }).click();
    const dialog = page.getByRole('dialog');

    await expect(
      dialog.getByRole('heading', { name: 'Environment check', level: 2 })
    ).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Install the Bitwarden CLI' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Install the CLI' }).click();
    await expect(dialog.getByRole('heading', { name: 'Install the Bitwarden CLI' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Hide install guide' }).click();
    await expect(dialog.getByRole('heading', { name: 'Install the Bitwarden CLI' })).toHaveCount(0);
  });
});

test.describe('About and manual updates', () => {
  test('shows the app version in the about dialog and closes it', async ({ page }) => {
    await gotoUnlocked(page);
    await page.getByRole('button', { name: 'About Deskwarden' }).click();
    const dialog = page.getByRole('dialog');

    await expect(dialog.getByRole('heading', { name: 'About Deskwarden' })).toBeVisible();
    await expect(dialog.getByText('v0.2.0-alpha.5')).toBeVisible();
    await expect(
      dialog.getByText('Tauri 2 · Rust · React 19 · Vite · Tailwind CSS v4')
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('checks for updates manually and reports when the app is up to date', async ({ page }) => {
    await gotoUnlocked(page);
    await page.getByRole('button', { name: 'Check for updates' }).click();
    const dialog = page.getByRole('dialog');

    await expect(dialog.getByRole('heading', { name: 'Check for Updates' })).toBeVisible();
    await expect(dialog.getByText('Deskwarden is up to date.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('downloads, installs and relaunches an update from the manual update dialog', async ({
    page,
  }) => {
    await gotoApp(page, {
      vaultState: 'unlocked',
      userEmail: EMAIL,
      settings: { theme: 'light' },
      updaterUpdate: UPDATE,
    });
    // Dismiss the automatic prompt, then check manually from settings.
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'Check for updates' }).click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByText(/Deskwarden 1.2.0 is available\. You are on 1\.1\.0\./)
    ).toBeVisible();
    await expect(dialog.getByText(/Fixes and improvements/)).toBeVisible();

    await dialog.getByRole('button', { name: 'Download and install' }).click();
    await expect(dialog.getByText('Update installed successfully.')).toBeVisible();
    expect(await bridge(page).getCalls('updater_install')).toHaveLength(1);

    await dialog.getByRole('button', { name: 'Relaunching…' }).click();
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('updater_relaunch')
          .then((calls) => calls.length)
      )
      .toBe(1);
  });
});
