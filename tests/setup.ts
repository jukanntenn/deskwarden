import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

import i18n, { initI18n } from '../src/lib/i18n';

// Stub the Tauri invoke bridge used in tests. Individual tests can override
// via `vi.mock('@tauri-apps/api/core', ...)`.
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => undefined),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => vi.fn()),
}));

// jsdom doesn't implement matchMedia; components using theme detection need it.
if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }),
  });
}

// jsdom doesn't implement scrollIntoView (used for keyboard selection).
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

// base-ui dispatches synthetic PointerEvents for switch/selection clicks.
if (!('PointerEvent' in window)) {
  class PointerEventMock extends MouseEvent {
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;
    constructor(type: string, params: PointerEventInit = {}) {
      super(type, params);
      this.pointerId = params.pointerId ?? 0;
      this.pointerType = params.pointerType ?? 'mouse';
      this.isPrimary = params.isPrimary ?? true;
    }
  }
  Object.defineProperty(window, 'PointerEvent', {
    writable: true,
    configurable: true,
    value: PointerEventMock,
  });
}

// base-ui positioners observe element size.
if (!('ResizeObserver' in window)) {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', {
    writable: true,
    configurable: true,
    value: ResizeObserverMock,
  });
}

// Components are rendered through real i18n in tests.
await initI18n();

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('en');
  const root = document.documentElement;
  root.lang = 'en';
  root.className = '';
  delete root.dataset.theme;
  root.style.colorScheme = '';
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
