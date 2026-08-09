import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Auto-cleanup after each test.
afterEach(() => {
  cleanup();
});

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
  // @ts-expect-error -- partial matchMedia stub for jsdom
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
}
