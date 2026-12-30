import { describe, expect, it, vi } from 'vitest';

import {
  applyResolvedTheme,
  getSystemPrefersDark,
  normalizeTheme,
  resolveTheme,
  watchSystemTheme,
} from './theme';

describe('normalizeTheme', () => {
  it.each(['light', 'dark', 'system'] as const)('keeps supported value %s', (value) => {
    expect(normalizeTheme(value)).toBe(value);
  });

  it.each([null, undefined, '', 'sepia', 'DARK'])('falls back to system for %s', (value) => {
    expect(normalizeTheme(value)).toBe('system');
  });
});

describe('resolveTheme', () => {
  it('returns explicit preferences unchanged', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('follows the OS preference when set to system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});

describe('getSystemPrefersDark', () => {
  it('reads the dark colour-scheme media query', () => {
    const spy = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect(getSystemPrefersDark()).toBe(true);
    expect(spy).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    spy.mockRestore();
  });
});

describe('watchSystemTheme', () => {
  it('subscribes to changes, forwards them and unsubscribes on cleanup', () => {
    let listener: ((event: MediaQueryListEvent) => void) | undefined;
    const removeEventListener = vi.fn();
    const addEventListener = vi.fn((_: string, cb: (event: MediaQueryListEvent) => void) => {
      listener = cb;
    });
    const spy = vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      media: '(prefers-color-scheme: dark)',
      addEventListener,
      removeEventListener,
    } as unknown as MediaQueryList);

    const onChange = vi.fn();
    const stop = watchSystemTheme(onChange);
    expect(addEventListener).toHaveBeenCalledWith('change', expect.any(Function));

    listener?.({ matches: true } as MediaQueryListEvent);
    expect(onChange).toHaveBeenCalledWith(true);

    stop();
    expect(removeEventListener).toHaveBeenCalledWith('change', listener);
    spy.mockRestore();
  });
});

describe('applyResolvedTheme', () => {
  it('toggles the dark class, data-theme and color-scheme', () => {
    applyResolvedTheme('dark');
    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');

    applyResolvedTheme('light');
    expect(document.documentElement).not.toHaveClass('dark');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });
});
