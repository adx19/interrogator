import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/clickable.e2e.ts",
  outputDir: "test-results/e2e-prod",
  reporter: "list",
  workers: 2,
  use: { baseURL: "http://127.0.0.1:3101" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec next start --port 3101 --hostname 127.0.0.1",
    url: "http://127.0.0.1:3101/signin",
    reuseExistingServer: false,
    timeout: 120000,
    env: { NEXT_PUBLIC_SUPABASE_URL: "https://test-project.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key", NEXT_PUBLIC_API_URL: "http://api.test", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
