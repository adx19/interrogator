import { defineConfig } from "vitest/config";

// next.config.ts validates the public variables when it loads, so tests need them too.
export default defineConfig({
  test: {
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://test-project.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
      NEXT_PUBLIC_API_URL: "http://api.test",
    },
  },
});
