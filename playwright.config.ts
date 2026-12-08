import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests for the screens. They run against `pnpm dev`: the real UI on
 * a throwaway database that is seeded afresh on every page load, so each test
 * starts from the same demo data and none can leak into the next.
 *
 * Two engines on purpose. Chromium is the quick one; WebKit is the family the
 * app's own window belongs to on macOS, and is where pointer and selection
 * quirks show up. Neither is the Tauri window itself: the Dock, the tray, the
 * global shortcut and the window's size are checked by hand.
 */
const PORT = 3001;

export default defineConfig({
  testDir: "e2e",
  // One test at a time: each one loads the whole app and a database into a
  // browser, and a machine running several at once has little left over.
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm dev",
    url: `http://localhost:${PORT}`,
    // `pnpm tauri dev` serves the same frontend on the same port.
    reuseExistingServer: true,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 900 } },
    },
  ],
});
