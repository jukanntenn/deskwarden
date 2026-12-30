import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';

import { settingsGet, settingsUpdate } from './settings';
import { ThemeProvider, useTheme } from './theme-provider';
import type { Settings } from './types';

vi.mock('./settings', () => ({ settingsGet: vi.fn(), settingsUpdate: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const settingsGetMock = vi.mocked(settingsGet);
const settingsUpdateMock = vi.mocked(settingsUpdate);
const toastErrorMock = vi.mocked(toast.error);

const baseSettings: Settings = {
  theme: 'system',
  language: null,
  hotkey: null,
  autofill_default_action: null,
  auto_lock: null,
  last_email: null,
  overlay_width: null,
  overlay_height: null,
};

function Probe() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => void setTheme('dark')}>
        go dark
      </button>
      <button type="button" onClick={() => void setTheme('light')}>
        go light
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>
  );
}

function mockMatchMedia(initialDark: boolean) {
  let listener: ((event: MediaQueryListEvent) => void) | undefined;
  const addEventListener = vi.fn((_: string, cb: (event: MediaQueryListEvent) => void) => {
    listener = cb;
  });
  const removeEventListener = vi.fn();
  const spy = vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: initialDark,
    media: '(prefers-color-scheme: dark)',
    addEventListener,
    removeEventListener,
  } as unknown as MediaQueryList);
  return {
    spy,
    trigger: (dark: boolean) => {
      act(() => {
        listener?.({ matches: dark } as MediaQueryListEvent);
      });
    },
    removeEventListener,
  };
}

beforeEach(() => {
  settingsGetMock.mockReset();
  settingsUpdateMock.mockReset();
  settingsGetMock.mockResolvedValue({ ...baseSettings });
  settingsUpdateMock.mockResolvedValue(undefined);
});

describe('ThemeProvider', () => {
  it('restores the persisted theme and applies it to the document', async () => {
    settingsGetMock.mockResolvedValue({ ...baseSettings, theme: 'dark' });
    renderProvider();

    await waitFor(() => expect(screen.getByTestId('theme')).toHaveTextContent('dark'));
    expect(screen.getByTestId('resolved')).toHaveTextContent('dark');
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('starts in system mode and follows live OS colour-scheme changes', async () => {
    const media = mockMatchMedia(false);
    renderProvider();

    await waitFor(() => expect(settingsGetMock).toHaveBeenCalled());
    expect(screen.getByTestId('theme')).toHaveTextContent('system');
    expect(screen.getByTestId('resolved')).toHaveTextContent('light');
    expect(document.documentElement).not.toHaveClass('dark');

    media.trigger(true);
    expect(screen.getByTestId('resolved')).toHaveTextContent('dark');
    expect(document.documentElement).toHaveClass('dark');

    media.trigger(false);
    expect(screen.getByTestId('resolved')).toHaveTextContent('light');

    expect(media.removeEventListener).not.toHaveBeenCalled();
    media.spy.mockRestore();
  });

  it('optimistically applies a new theme and persists it', async () => {
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('theme')).toHaveTextContent('system'));

    fireEvent.click(screen.getByRole('button', { name: 'go dark' }));
    expect(screen.getByTestId('theme')).toHaveTextContent('dark');
    expect(document.documentElement).toHaveClass('dark');
    await waitFor(() => expect(settingsUpdateMock).toHaveBeenCalledWith({ theme: 'dark' }));
  });

  it('reverts the theme and reports the error when persisting fails', async () => {
    settingsGetMock.mockResolvedValue({ ...baseSettings, theme: 'light' });
    settingsUpdateMock.mockRejectedValue({
      code: 'INTERNAL_ERROR',
      message: 'store unavailable',
    });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('theme')).toHaveTextContent('light'));

    fireEvent.click(screen.getByRole('button', { name: 'go dark' }));
    expect(screen.getByTestId('theme')).toHaveTextContent('dark');

    await waitFor(() => expect(screen.getByTestId('theme')).toHaveTextContent('light'));
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'));
    expect(toastErrorMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the system default when reading settings fails', async () => {
    settingsGetMock.mockRejectedValue(new Error('boom'));
    renderProvider();
    await waitFor(() => expect(settingsGetMock).toHaveBeenCalled());
    expect(screen.getByTestId('theme')).toHaveTextContent('system');
  });

  it('ignores a settings response that arrives after unmount', async () => {
    let resolve!: (value: Settings) => void;
    settingsGetMock.mockReturnValue(
      new Promise<Settings>((res) => {
        resolve = res;
      })
    );
    const { unmount } = renderProvider();
    unmount();
    await act(async () => {
      resolve({ ...baseSettings, theme: 'dark' });
      await Promise.resolve();
    });
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('throws when useTheme is used outside a provider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow('useTheme must be used within a ThemeProvider');
    consoleSpy.mockRestore();
  });
});
