import { defineConfig, devices } from '@playwright/test';

/**
 * Browser-mode end-to-end tests against the Vite frontend with a mocked Tauri
 * IPC boundary (see tests/e2e/tauri-mock.ts). Runs at the real window sizes:
 *   main window    — 700×520 (src-tauri/tauri.conf.json)
 *   overlay window — 420×400
 */
export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results/playwright',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'main',
      testMatch: /main\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 700, height: 520 } },
    },
    {
      name: 'overlay',
      testMatch: /overlay\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 420, height: 400 } },
    },
    {
      name: 'visual',
      testMatch: /visual\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 700, height: 520 } },
    },
  ],
  webServer: {
    command: 'pnpm exec vite --host 127.0.0.1 --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
