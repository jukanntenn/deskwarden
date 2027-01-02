import { expect, test } from '@playwright/test';

import { DEFAULT_ITEMS, installTauriMock } from './tauri-mock';

const OUT = 'test-results/visual';

test('login server picker states (light)', async ({ page }) => {
  await installTauriMock(page, {
    vaultState: 'unauthenticated',
    settings: { theme: 'light' },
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
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-login-server-collapsed-light.png` });

  await page.getByRole('button', { name: /Signing in to/ }).click();
  await page.getByRole('group', { name: 'Vault server' }).waitFor();
  await page.screenshot({ path: `${OUT}/main-login-server-cloud-light.png` });

  await page.getByRole('button', { name: 'Self-hosted' }).click();
  await page.getByLabel('Server address').fill('https://vault.example.com');
  await expect(page.getByText('Server reachable · 42 ms')).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-login-server-self-hosted-light.png` });
});

test('unconfigured server recovery (light + dark zh)', async ({ page }) => {
  await installTauriMock(page, {
    vaultState: 'unauthenticated',
    accountServerUrl: 'https://vault.example.com',
    settings: { theme: 'light' },
  });
  await page.goto('/');
  await page.getByLabel('Email').fill('alice@example.com');
  await page.getByLabel('Master password', { exact: true }).fill('Dw!E2E-Vault-2026#kQ7');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Bitwarden cloud rejected these credentials');
  await page.getByRole('button', { name: 'Self-hosted' }).click();
  await page.getByLabel('Server address').fill('https://vault.example.com');
  await expect(page.getByText('Server reachable · 23 ms')).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-login-server-recovery-light.png` });

  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  });
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: '中文' }).click();
  await expect(page.getByText('Bitwarden 云端拒绝了这些凭据')).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-login-server-recovery-zh-dark.png` });
});

test('unlock (light)', async ({ page }) => {
  await installTauriMock(page, {
    vaultState: 'locked',
    userEmail: 'alice@example.com',
    settings: { theme: 'light' },
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-unlock-light.png` });
});

test('login 2FA step (light)', async ({ page }) => {
  await installTauriMock(page, {
    vaultState: 'unauthenticated',
    twoFactor: true,
    settings: { theme: 'light' },
  });
  await page.goto('/');
  await page.getByLabel('Email').fill('alice@example.com');
  await page.getByLabel('Master password', { exact: true }).fill('Dw!E2E-Vault-2026#kQ7');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Verify and sign in' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-login-2fa-light.png` });
});

test('settings light + menu + dark + zh', async ({ page }) => {
  await installTauriMock(page, {
    vaultState: 'unlocked',
    userEmail: 'alice@example.com',
    settings: { theme: 'light' },
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page.getByText('alice@example.com').first()).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-settings-light.png` });

  await page.getByRole('combobox', { name: 'Color theme' }).click();
  await expect(page.getByRole('option', { name: 'Dark' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-theme-menu-light.png` });
  await page.getByRole('option', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.screenshot({ path: `${OUT}/main-settings-dark.png` });

  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: '中文' }).click();
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible();
  await page.screenshot({ path: `${OUT}/main-settings-zh-dark.png` });
});

test('overlay visual states', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 400 });
  await installTauriMock(page, {
    vaultState: 'unlocked',
    userEmail: 'alice@example.com',
    settings: { theme: 'light', language: 'en' },
    items: DEFAULT_ITEMS,
  });
  await page.goto('/#overlay');
  await expect(page.getByRole('option', { name: /GitHub/ })).toBeVisible();
  await page.evaluate(() => {
    const e2e = (window as unknown as { __E2E__: { emit(e: string, p: unknown): void } }).__E2E__;
    e2e.emit('overlay:opened', { direction: 'down' });
  });
  await page.screenshot({ path: `${OUT}/overlay-light.png` });

  await page.getByRole('textbox').fill('bank');
  await page.screenshot({ path: `${OUT}/overlay-search-light.png` });

  await page.getByRole('textbox').fill('zzz');
  await expect(page.getByText('No matching items')).toBeVisible();
  await page.screenshot({ path: `${OUT}/overlay-no-results-light.png` });

  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  });
  await page.screenshot({ path: `${OUT}/overlay-dark.png` });
});
