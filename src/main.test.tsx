import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function findType(node: unknown, type: unknown): boolean {
  if (node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some((child) => findType(child, type));
  const element = node as { type?: unknown; props?: { children?: unknown } };
  if (element.type === type) return true;
  return findType(element.props?.children, type);
}

describe('main entry', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<div id="root"></div>';
    window.location.hash = '';
  });

  afterEach(() => {
    vi.doUnmock('react-dom/client');
    vi.doUnmock('./App');
    vi.doUnmock('./overlay/OverlayApp');
    vi.doUnmock('./lib/i18n');
    vi.doUnmock('./lib/state');
    vi.doUnmock('./lib/theme-provider');
  });

  function mockEntry(isOverlay: boolean) {
    const App = () => null;
    const OverlayApp = () => null;
    const render = vi.fn();
    const createRoot = vi.fn(() => ({ render }));
    const initI18n = vi.fn(() => Promise.resolve());
    vi.doMock('react-dom/client', () => ({ default: { createRoot } }));
    vi.doMock('./App', () => ({ default: App }));
    vi.doMock('./overlay/OverlayApp', () => ({ OverlayApp }));
    vi.doMock('./lib/i18n', () => ({ initI18n }));
    vi.doMock('./lib/state', () => ({ queryClient: {} }));
    vi.doMock('./lib/theme-provider', () => ({
      ThemeProvider: ({ children }: { children: unknown }) => children,
    }));
    if (isOverlay) window.location.hash = '#overlay';
    return { App, OverlayApp, createRoot, render, initI18n };
  }

  it('mounts the main app on the root element when no overlay hash is set', async () => {
    const { App, OverlayApp, createRoot, render, initI18n } = mockEntry(false);

    await import('./main');

    await waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    expect(initI18n).toHaveBeenCalledTimes(1);
    expect(createRoot).toHaveBeenCalledWith(document.getElementById('root'));
    expect(document.getElementById('root')?.classList.contains('overlay-root')).toBe(false);

    const tree = render.mock.calls[0][0];
    expect(findType(tree, App)).toBe(true);
    expect(findType(tree, OverlayApp)).toBe(false);
  });

  it('marks the root and mounts the overlay app for the #overlay hash', async () => {
    const { App, OverlayApp, render } = mockEntry(true);

    await import('./main');

    await waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    expect(document.getElementById('root')?.classList.contains('overlay-root')).toBe(true);

    const tree = render.mock.calls[0][0];
    expect(findType(tree, OverlayApp)).toBe(true);
    expect(findType(tree, App)).toBe(false);
  });

  it('ignores primitives while scanning the rendered tree', () => {
    expect(findType(null, () => null)).toBe(false);
    expect(findType('text', () => null)).toBe(false);
    expect(findType(42, () => null)).toBe(false);
  });
});
