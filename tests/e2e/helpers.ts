import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Dw!E2E-Vault-2026#kQ7';

interface E2EBridge {
  emit(event: string, payload: unknown): void;
  getCalls(cmd: string): Record<string, unknown>[];
  allCalls(): { cmd: string; args: Record<string, unknown> }[];
  set(patch: Record<string, unknown>): void;
  setSettings(patch: Record<string, unknown>): void;
  setDelay(cmd: string, ms: number): void;
  state: { settings: Record<string, unknown>; vaultState: string; userEmail: string | null };
}

type WindowWithBridge = Window & { __E2E__: E2EBridge };

/** Typed access to the in-page Tauri mock bridge (`tests/e2e/tauri-mock.ts`). */
export function bridge(page: Page) {
  return {
    emit: (event: string, payload: unknown) =>
      page.evaluate(([e, p]) => (window as unknown as WindowWithBridge).__E2E__.emit(e, p), [
        event,
        payload,
      ] as [string, unknown]),
    getCalls: (cmd: string) =>
      page.evaluate((c) => (window as unknown as WindowWithBridge).__E2E__.getCalls(c), cmd),
    set: (patch: Record<string, unknown>) =>
      page.evaluate((p) => (window as unknown as WindowWithBridge).__E2E__.set(p), patch),
    setSettings: (patch: Record<string, unknown>) =>
      page.evaluate((p) => (window as unknown as WindowWithBridge).__E2E__.setSettings(p), patch),
    settings: () =>
      page.evaluate(() => (window as unknown as WindowWithBridge).__E2E__.state.settings),
  };
}

/**
 * The window must never scroll: the document, body and the main content
 * region all have to fit the fixed 700×520 viewport.
 */
export async function expectNoVerticalScroll(page: Page) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const main = document.querySelector('main');
    return {
      doc: { scroll: doc.scrollHeight, client: doc.clientHeight },
      body: { scroll: body.scrollHeight, client: body.clientHeight },
      main: main ? { scroll: main.scrollHeight, client: main.clientHeight } : null,
    };
  });
  expect(metrics.doc.scroll, 'document must not scroll vertically').toBeLessThanOrEqual(
    metrics.doc.client
  );
  expect(metrics.body.scroll, 'body must not scroll vertically').toBeLessThanOrEqual(
    metrics.body.client
  );
  if (metrics.main) {
    expect(metrics.main.scroll, 'main region must not scroll vertically').toBeLessThanOrEqual(
      metrics.main.client
    );
  }
}
