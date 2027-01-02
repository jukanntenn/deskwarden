import { expect, test, type Page } from '@playwright/test';

import { bridge, expectNoVerticalScroll } from './helpers';
import { DEFAULT_ITEMS, installTauriMock, type InstallOptions, type MockItem } from './tauri-mock';

const SEARCH = 'Search your vault…';

const BASE: InstallOptions = {
  vaultState: 'unlocked',
  userEmail: 'alice@example.com',
  settings: { theme: 'light', language: 'en' },
  items: DEFAULT_ITEMS,
};

async function openOverlay(page: Page, options: InstallOptions = {}) {
  await installTauriMock(page, { ...BASE, ...options });
  await page.goto('/#overlay');
  await expect(page.getByRole('listbox', { name: SEARCH })).toBeVisible();
}

function search(page: Page) {
  return page.getByRole('textbox', { name: SEARCH });
}

test.describe('Overlay list states', () => {
  test('shows the loading skeleton, then cached items with status hints', async ({ page }) => {
    await installTauriMock(page, { ...BASE, delays: { vault_list_items: 500 } });
    await page.goto('/#overlay');

    await expect(page.getByRole('status', { name: 'Loading…' })).toBeVisible();
    await expect(page.getByRole('listbox', { name: SEARCH })).toBeVisible();

    await expect(page.getByRole('option')).toHaveCount(4);
    const first = page.getByRole('option').first();
    await expect(first).toContainText('GitHub');
    await expect(first).toContainText('alice@example.com');
    await expect(first).toContainText('Favorite');
    await expect(page.getByText('4 items')).toBeVisible();
    await expect(page.getByText('Fill', { exact: true })).toBeVisible();
    await expect(page.getByText('User + pass')).toBeVisible();
    await expect(search(page)).toBeFocused();
    await expectNoVerticalScroll(page);
  });

  test('shows an empty state when the vault has no items', async ({ page }) => {
    await installTauriMock(page, { ...BASE, items: [] });
    await page.goto('/#overlay');

    await expect(page.getByText('Your vault is empty')).toBeVisible();
    await expect(
      page.getByText('Add logins in Bitwarden, then sync to see them here.')
    ).toBeVisible();
    await expect(page.getByText('0 items')).toBeVisible();
    await expect(page.getByRole('option')).toHaveCount(0);
    await expectNoVerticalScroll(page);
  });

  test('reports load failures and retries', async ({ page }) => {
    await installTauriMock(page, {
      ...BASE,
      listError: {
        code: 'VAULT_LIST_FAILED',
        message: 'backend offline',
        suggestion: 'retry_later',
      },
    });
    await page.goto('/#overlay');

    await expect(page.getByText("Couldn't load your vault")).toBeVisible();
    await expect(page.getByText('Could not load vault items.').first()).toBeVisible();
    await expect(page.getByText('Check the Bitwarden CLI connection and try again.')).toBeVisible();

    await bridge(page).set({ listError: null });
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('option')).toHaveCount(4);
  });

  test('scrolls long vaults inside the panel without page scrollbars', async ({ page }) => {
    const many: MockItem[] = Array.from({ length: 16 }, (_, i) => ({
      id: `item-${i}`,
      name: `Item ${i}`,
      username: `user-${i}`,
      uris: [],
      cipher_type: 1,
      favorite: false,
      folder_id: null,
    }));
    await openOverlay(page, { items: many });

    await expect(page.getByRole('option')).toHaveCount(16);
    await expectNoVerticalScroll(page);
    const box = await page
      .getByRole('listbox', { name: SEARCH })
      .evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(box.scroll).toBeGreaterThan(box.client);

    await bridge(page).emit('overlay:opened', { direction: 'down' });
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowDown');
    const tenth = page.getByRole('option').nth(10);
    await expect(tenth).toHaveAttribute('aria-selected', 'true');
    await expect(tenth).toBeInViewport();
  });
});

test.describe('Overlay search', () => {
  test('filters items, shows counts and clears the query', async ({ page }) => {
    await openOverlay(page);

    await search(page).fill('bank');
    await expect(page.getByRole('option')).toHaveCount(1);
    await expect(page.getByRole('option')).toContainText('Bank of Example');
    await expect(page.getByText('1 of 4')).toBeVisible();

    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(4);
    await expect(page.getByText('4 items')).toBeVisible();
  });

  test('shows a no-results state and ignores Enter when nothing matches', async ({ page }) => {
    await openOverlay(page);

    await search(page).fill('zzz');
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(page.getByText('No matching items')).toBeVisible();
    await expect(
      page.getByText('Nothing matches “zzz”. Try a name, username, or website.')
    ).toBeVisible();
    await expect(page.getByText('0 of 4')).toBeVisible();

    await search(page).press('Enter');
    await search(page).press('ArrowDown');
    await page.waitForTimeout(150);
    expect(await bridge(page).getCalls('autofill_inject')).toHaveLength(0);
  });

  test('handles Escape from the search box and the window', async ({ page }) => {
    await openOverlay(page);

    await search(page).press('Escape');
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('overlay_hide')
          .then((c) => c.length)
      )
      .toBe(1);

    await page.locator('body').press('Escape');
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('overlay_hide')
          .then((c) => c.length)
      )
      .toBe(2);
  });
});

test.describe('Overlay selection and injection', () => {
  test('moves the selection with arrows and fills the highlighted item on Enter', async ({
    page,
  }) => {
    await openOverlay(page, { delays: { autofill_inject: 600 } });
    await bridge(page).emit('overlay:opened', { direction: 'down' });
    await expect(search(page)).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option').nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('Filling password…');
    await expect(page.getByRole('progressbar', { name: 'Filling password…' })).toBeVisible();
    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-gmail', action: 'password' },
    ]);

    await expect
      .poll(() =>
        bridge(page)
          .getCalls('overlay_hide')
          .then((c) => c.length)
      )
      .toBe(1);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
  });

  test('fills an item by clicking it', async ({ page }) => {
    await openOverlay(page);

    await page.getByRole('option', { name: /Bank of Example/ }).click();

    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-bank', action: 'password' },
    ]);
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('overlay_hide')
          .then((c) => c.length)
      )
      .toBe(1);
  });

  test('ignores repeated input while an injection is in flight', async ({ page }) => {
    await openOverlay(page, { delays: { autofill_inject: 600 } });
    await bridge(page).emit('overlay:opened', { direction: 'down' });

    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByText('Filling password…')).toBeVisible();

    await expect(page.getByRole('progressbar')).toHaveCount(0);
    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-github', action: 'password' },
    ]);
    expect(await bridge(page).getCalls('overlay_hide')).toHaveLength(1);
    await expect(page.getByRole('option').nth(0)).toHaveAttribute('aria-selected', 'true');
  });

  test('Ctrl+Enter fills username then password', async ({ page }) => {
    await openOverlay(page);
    await bridge(page).emit('overlay:opened', { direction: 'down' });

    await page.keyboard.press('Control+Enter');

    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-github', action: 'username_then_password' },
    ]);
  });

  test('Meta+Enter fills only the password when the item has no username', async ({ page }) => {
    await openOverlay(page);
    await bridge(page).emit('overlay:opened', { direction: 'down' });
    await search(page).fill('Recovery');
    await expect(page.getByRole('option')).toHaveCount(1);

    await page.keyboard.press('Meta+Enter');

    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-recovery', action: 'password' },
    ]);
  });

  test('Alt+Enter fills the username when the item has one', async ({ page }) => {
    await openOverlay(page);
    await bridge(page).emit('overlay:opened', { direction: 'down' });
    await page.keyboard.press('ArrowDown');

    await page.keyboard.press('Alt+Enter');

    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-gmail', action: 'username' },
    ]);
  });

  test('modifier shortcuts fall back to password for items without a username', async ({
    page,
  }) => {
    await openOverlay(page);
    await bridge(page).emit('overlay:opened', { direction: 'down' });
    await search(page).fill('Recovery');
    await expect(page.getByRole('option')).toHaveCount(1);

    await page.keyboard.press('Alt+Enter');

    expect(await bridge(page).getCalls('autofill_inject')).toEqual([
      { itemId: 'item-recovery', action: 'password' },
    ]);
  });

  test('keeps the overlay open after an injection failure so the error stays readable', async ({
    page,
  }) => {
    await openOverlay(page, {
      injectError: { code: 'AUTOFILL_NO_PASSWORD', message: 'This item has no password.' },
    });

    await page.keyboard.press('Enter');

    await expect(page.getByText('This item has no password.').first()).toBeVisible();
    await expect(page.getByRole('listbox')).toBeVisible();
    expect(await bridge(page).getCalls('overlay_hide')).toHaveLength(0);

    await page.keyboard.press('Escape');
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('overlay_hide')
          .then((c) => c.length)
      )
      .toBe(1);
  });
});

test.describe('Overlay summon lifecycle', () => {
  test('overlay:opened resets search and selection, refocuses and refetches', async ({ page }) => {
    await openOverlay(page);
    await search(page).fill('bank');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear search' }).focus();

    await bridge(page).emit('overlay:opened', { direction: 'down' });

    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(4);
    await expect(page.getByText('4 items')).toBeVisible();
    await expect(page.getByRole('option').nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect
      .poll(() =>
        bridge(page)
          .getCalls('vault_list_items')
          .then((c) => c.length)
      )
      .toBeGreaterThanOrEqual(2);
  });
});

test.describe('Overlay appearance and language', () => {
  test('applies the stored dark theme', async ({ page }) => {
    await openOverlay(page, { settings: { theme: 'dark', language: 'en' } });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('applies the stored language on mount', async ({ page }) => {
    await installTauriMock(page, {
      ...BASE,
      settings: { theme: 'light', language: 'zh' },
    });
    await page.goto('/#overlay');

    await expect(page.getByRole('textbox', { name: '搜索密码库…' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    await expect(page.getByText('4 个条目')).toBeVisible();
    await expect(page.getByText('填充', { exact: true })).toBeVisible();
  });
});
