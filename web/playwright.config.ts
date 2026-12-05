import { defineConfig, devices } from "@playwright/test";

// Smoke tests: every page loads with the API and Supabase faked by route interception.
// Browsers live inside node_modules (PLAYWRIGHT_BROWSERS_PATH=0, set by the scripts).
const PORT = 3100;
const CROSS_BROWSER = /(smoke|home|theme|clickable|session|profile)\.e2e\.ts$/;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  outputDir: "test-results/e2e",
  reporter: "list",
  timeout: 60_000,
  // `next dev` compiles each route on first visit; many workers at once starve it and time out.
  workers: 2,
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // The other engines run the flows a visitor meets first, not the whole suite.
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      testMatch: CROSS_BROWSER,
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      testMatch: CROSS_BROWSER,
    },
  ],
  webServer: {
    command: `pnpm exec next dev --port ${PORT} --hostname 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/signin`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://test-project.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
      NEXT_PUBLIC_API_URL: "http://api.test",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
