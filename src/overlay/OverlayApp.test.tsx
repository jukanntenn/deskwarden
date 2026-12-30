import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { listen } from '@tauri-apps/api/event';

import { autofillInject, overlayHide, settingsGet, vaultListItems } from '../lib/settings';
import type { CipherSummary, Settings } from '../lib/types';
import i18n from '../lib/i18n';
import { OverlayApp } from './OverlayApp';

vi.mock('../lib/settings', () => ({
  autofillInject: vi.fn(),
  overlayHide: vi.fn(),
  settingsGet: vi.fn(),
  vaultListItems: vi.fn(),
}));
vi.mock('../lib/theme-provider', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}));
vi.mock('sonner', () => ({
  Toaster: () => null,
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

const vaultListItemsMock = vi.mocked(vaultListItems);
const autofillInjectMock = vi.mocked(autofillInject);
const overlayHideMock = vi.mocked(overlayHide);
const settingsGetMock = vi.mocked(settingsGet);
const toastErrorMock = vi.mocked(toast.error);
const listenMock = vi.mocked(listen);
vi.spyOn(console, 'error').mockImplementation(() => {});

const ITEMS: CipherSummary[] = [
  {
    id: '1',
    name: 'GitHub',
    username: 'alice',
    uris: ['https://github.com'],
    cipher_type: 1,
    favorite: false,
    folder_id: null,
  },
  {
    id: '2',
    name: 'Gmail',
    username: 'me@gmail.com',
    uris: ['https://mail.google.com'],
    cipher_type: 1,
    favorite: true,
    folder_id: null,
  },
  {
    id: '3',
    name: 'Bank of Example',
    username: 'alice-bank',
    uris: ['https://bank.example'],
    cipher_type: 3,
    favorite: false,
    folder_id: null,
  },
  {
    id: '4',
    name: 'Recovery codes',
    username: null,
    uris: [],
    cipher_type: 2,
    favorite: false,
    folder_id: null,
  },
];

const SETTINGS: Settings = {
  theme: 'system',
  language: null,
  hotkey: 'Ctrl+Alt+\\',
  autofill_default_action: 'username_then_password',
  auto_lock: 'on_app_exit',
  last_email: null,
  overlay_width: null,
  overlay_height: null,
};

type Handler = (event: { payload: unknown }) => void;
let handlers: Record<string, Handler>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderOverlay() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <OverlayApp />
    </QueryClientProvider>
  );
  return { client, ...view };
}

function emitOpened() {
  act(() => {
    handlers['overlay:opened']?.({ payload: { direction: 'up' } });
  });
}

function press(key: string, init: Record<string, boolean> = {}) {
  fireEvent.keyDown(window, { key, ...init });
}

async function renderLoaded() {
  const view = renderOverlay();
  await screen.findByRole('listbox');
  return view;
}

function selectedOption() {
  return screen
    .getAllByRole('option')
    .find((option) => option.getAttribute('aria-selected') === 'true');
}

beforeEach(() => {
  handlers = {};
  vaultListItemsMock.mockReset();
  autofillInjectMock.mockReset();
  overlayHideMock.mockReset();
  settingsGetMock.mockReset();
  toastErrorMock.mockReset();
  listenMock.mockReset();

  listenMock.mockImplementation(async (event, handler) => {
    handlers[event as string] = handler as unknown as Handler;
    return () => {};
  });
  vaultListItemsMock.mockResolvedValue(ITEMS);
  autofillInjectMock.mockResolvedValue(undefined);
  overlayHideMock.mockResolvedValue(undefined);
  settingsGetMock.mockResolvedValue({ ...SETTINGS });
});

describe('OverlayApp list states', () => {
  it('shows a skeleton while loading, then lists the cached items', async () => {
    renderOverlay();
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();

    expect(await screen.findByRole('listbox', { name: 'Search your vault…' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(screen.getByText('4 items')).toBeInTheDocument();
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.getByText('Secure note')).toBeInTheDocument();
  });

  it('shows an empty state when the vault has no items', async () => {
    vaultListItemsMock.mockResolvedValue([]);
    renderOverlay();
    expect(await screen.findByText('Your vault is empty')).toBeInTheDocument();
    expect(
      screen.getByText('Add logins in Bitwarden, then sync to see them here.')
    ).toBeInTheDocument();
    expect(screen.getByText('0 items')).toBeInTheDocument();
  });

  it('reports load failures and retries from the empty state', async () => {
    vaultListItemsMock
      .mockRejectedValueOnce({ code: 'VAULT_LIST_FAILED', message: 'boom' })
      .mockResolvedValueOnce(ITEMS);
    renderOverlay();

    expect(await screen.findByText("Couldn't load your vault")).toBeInTheDocument();
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
    expect(
      screen.getByText('Check the Bitwarden CLI connection and try again.')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(vaultListItemsMock).toHaveBeenCalledTimes(2);
  });
});

describe('OverlayApp search', () => {
  it('filters items, reports the result count and clears the query', async () => {
    await renderLoaded();
    const search = screen.getByRole('textbox', { name: 'Search your vault…' });

    fireEvent.change(search, { target: { value: 'git' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByText('1 of 4')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(screen.getByText('4 items')).toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it('shows a no-results state and ignores keys that have no target', async () => {
    await renderLoaded();
    const search = screen.getByRole('textbox', { name: 'Search your vault…' });

    fireEvent.change(search, { target: { value: '  zzz  ' } });
    expect(screen.getByText('No matching items')).toBeInTheDocument();
    expect(
      screen.getByText('Nothing matches “zzz”. Try a name, username, or website.')
    ).toBeInTheDocument();
    expect(screen.getByText('0 of 4')).toBeInTheDocument();

    press('ArrowDown');
    press('ArrowUp');
    press('Enter');
    expect(autofillInjectMock).not.toHaveBeenCalled();
  });
});

describe('OverlayApp keyboard and selection', () => {
  it('moves the selection with the arrow keys, clamping at both ends', async () => {
    await renderLoaded();

    expect(selectedOption()).toHaveTextContent('GitHub');
    press('ArrowDown');
    expect(selectedOption()).toHaveTextContent('Gmail');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    expect(selectedOption()).toHaveTextContent('Recovery codes');
    press('ArrowUp');
    expect(selectedOption()).toHaveTextContent('Bank of Example');
    press('a');
    expect(selectedOption()).toHaveTextContent('Bank of Example');
  });

  it('fills the highlighted item on Enter and shows progress while injecting', async () => {
    const pending = deferred<void>();
    autofillInjectMock.mockReturnValue(pending.promise);
    await renderLoaded();
    emitOpened();

    press('ArrowDown');
    press('Enter');

    expect(autofillInjectMock).toHaveBeenCalledWith('2', 'password');
    const filling = await screen.findByRole('status');
    expect(filling).toHaveTextContent('Filling password…');
    expect(screen.getByRole('progressbar', { name: 'Filling password…' })).toBeInTheDocument();

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(overlayHideMock).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        screen.queryByRole('progressbar', { name: 'Filling password…' })
      ).not.toBeInTheDocument()
    );
  });

  it('ignores keys and repeated selections while an injection is in flight', async () => {
    const pending = deferred<void>();
    autofillInjectMock.mockReturnValue(pending.promise);
    await renderLoaded();
    emitOpened();

    press('Enter');
    press('Enter');
    press('ArrowDown');
    fireEvent.click(screen.getAllByRole('option')[2]);
    expect(autofillInjectMock).toHaveBeenCalledTimes(1);
    expect(selectedOption()).toHaveTextContent('GitHub');

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(overlayHideMock).toHaveBeenCalledTimes(1));
  });

  it('ignores Escape and IME keys while an injection is in flight', async () => {
    const pending = deferred<void>();
    autofillInjectMock.mockReturnValue(pending.promise);
    await renderLoaded();
    emitOpened();

    press('Enter');
    press('Escape');
    expect(overlayHideMock).not.toHaveBeenCalled();

    const composing = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(composing, 'isComposing', { value: true });
    fireEvent(window, composing);
    press('Process');
    expect(autofillInjectMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(overlayHideMock).toHaveBeenCalledTimes(1));
  });

  it('selects an item with a click', async () => {
    await renderLoaded();
    fireEvent.click(screen.getAllByRole('option')[2]);
    expect(autofillInjectMock).toHaveBeenCalledWith('3', 'password');
    await waitFor(() => expect(overlayHideMock).toHaveBeenCalledTimes(1));
  });

  it('maps Ctrl+Enter to username + password when the item has a username', async () => {
    await renderLoaded();
    press('Enter', { ctrlKey: true });
    expect(autofillInjectMock).toHaveBeenCalledWith('1', 'username_then_password');
  });

  it('maps Meta+Enter to password when the item has no username', async () => {
    await renderLoaded();
    const search = screen.getByRole('textbox', { name: 'Search your vault…' });
    fireEvent.change(search, { target: { value: 'Recovery' } });
    press('Enter', { metaKey: true });
    expect(autofillInjectMock).toHaveBeenCalledWith('4', 'password');
  });

  it('maps Alt+Enter to username when available', async () => {
    await renderLoaded();
    press('Enter', { altKey: true });
    expect(autofillInjectMock).toHaveBeenCalledWith('1', 'username');
  });

  it('maps Alt+Enter to password when the item has no username', async () => {
    await renderLoaded();
    const search = screen.getByRole('textbox', { name: 'Search your vault…' });
    fireEvent.change(search, { target: { value: 'Recovery' } });
    press('Enter', { altKey: true });
    expect(autofillInjectMock).toHaveBeenCalledWith('4', 'password');
  });

  it('closes the overlay from the window or the search box with Escape', async () => {
    await renderLoaded();

    press('Escape');
    expect(overlayHideMock).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search your vault…' }), {
      key: 'Escape',
    });
    expect(overlayHideMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the overlay open after a failed injection so the error stays readable', async () => {
    autofillInjectMock.mockRejectedValue({
      code: 'VAULT_ITEM_NOT_FOUND',
      message: 'Item not found.',
      suggestion: 'resync_vault',
    });
    await renderLoaded();

    press('Enter');

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(overlayHideMock).not.toHaveBeenCalled();
    // The list is still on screen and the overlay can be dismissed with Esc.
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    press('Escape');
    expect(overlayHideMock).toHaveBeenCalledTimes(1);
  });
});

describe('OverlayApp summon lifecycle', () => {
  it('resets search and selection, refocuses, and refetches on overlay:opened', async () => {
    await renderLoaded();
    const search = screen.getByRole('textbox', { name: 'Search your vault…' });
    fireEvent.change(search, { target: { value: 'git' } });
    press('ArrowDown');
    expect(screen.getAllByRole('option')).toHaveLength(1);

    emitOpened();

    await waitFor(() => expect(vaultListItemsMock).toHaveBeenCalledTimes(2));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(4));
    expect(selectedOption()).toHaveTextContent('GitHub');
  });

  it('keeps the list visible during a background refetch with cached items', async () => {
    await renderLoaded();
    const pending = deferred<CipherSummary[]>();
    vaultListItemsMock.mockReturnValueOnce(pending.promise);

    emitOpened();
    await waitFor(() => expect(vaultListItemsMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('status', { name: 'Loading…' })).not.toBeInTheDocument();
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await act(async () => {
      pending.resolve(ITEMS);
      await Promise.resolve();
    });
  });

  it('shows the skeleton again when a refetch starts with no cached items', async () => {
    vaultListItemsMock.mockResolvedValueOnce([]);
    renderOverlay();
    expect(await screen.findByText('Your vault is empty')).toBeInTheDocument();

    const pending = deferred<CipherSummary[]>();
    vaultListItemsMock.mockReturnValueOnce(pending.promise);
    emitOpened();

    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
    );

    await act(async () => {
      pending.resolve(ITEMS);
      await Promise.resolve();
    });
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
  });
});

describe('OverlayApp language sync', () => {
  it('applies the stored language on mount', async () => {
    settingsGetMock.mockResolvedValue({ ...SETTINGS, language: 'zh' });
    await renderLoaded();
    await waitFor(() => expect(i18n.language).toBe('zh'));
    expect(document.documentElement.lang).toBe('zh');
  });

  it('leaves the current language alone when the stored one matches', async () => {
    settingsGetMock.mockResolvedValue({ ...SETTINGS, language: 'en' });
    await renderLoaded();
    await waitFor(() => expect(settingsGetMock).toHaveBeenCalled());
    expect(i18n.language).toBe('en');
    expect(localStorage.getItem('deskwarden-lang')).toBe('en');
  });

  it('does nothing when no language is stored or settings cannot be read', async () => {
    settingsGetMock.mockResolvedValue({ ...SETTINGS, language: null });
    const view = renderOverlay();
    await screen.findByRole('listbox');
    await waitFor(() => expect(settingsGetMock).toHaveBeenCalled());
    expect(i18n.language).toBe('en');
    view.unmount();

    settingsGetMock.mockRejectedValue(new Error('offline'));
    renderOverlay();
    await screen.findByRole('listbox');
    await waitFor(() => expect(settingsGetMock).toHaveBeenCalledTimes(2));
    expect(i18n.language).toBe('en');
  });

  it('ignores a stored language that arrives after unmount', async () => {
    const pending = deferred<Settings>();
    settingsGetMock.mockReturnValue(pending.promise);
    const view = renderOverlay();
    view.unmount();
    await act(async () => {
      pending.resolve({ ...SETTINGS, language: 'zh' });
      await Promise.resolve();
    });
    expect(i18n.language).toBe('en');
  });
});

describe('OverlayApp event cleanup', () => {
  it('swallows failures while unsubscribing on unmount', async () => {
    const unlisten = vi.fn(() => {
      throw new Error('bridge gone');
    });
    listenMock.mockResolvedValue(unlisten as unknown as () => void);
    const view = renderOverlay();
    await screen.findByRole('listbox');

    view.unmount();
    await waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1));
  });
});
