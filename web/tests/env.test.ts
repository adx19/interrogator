import { afterEach, describe, expect, test, vi } from "vitest";

import { parsePublicEnv } from "../lib/env";

const GOOD = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
  NEXT_PUBLIC_API_URL: "https://api.example.com",
};

describe("parsePublicEnv", () => {
  test("accepts a complete set", () => {
    expect(parsePublicEnv(GOOD)).toEqual(GOOD);
  });

  test.each(Object.keys(GOOD))("fails when %s is missing", (name) => {
    const env: Record<string, string | undefined> = { ...GOOD };
    delete env[name];
    expect(() => parsePublicEnv(env)).toThrow(name);
  });

  test("fails when a value is empty", () => {
    expect(() =>
      parsePublicEnv({ ...GOOD, NEXT_PUBLIC_SUPABASE_ANON_KEY: "" }),
    ).toThrow("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  });

  test("fails when a URL is not a URL", () => {
    expect(() =>
      parsePublicEnv({ ...GOOD, NEXT_PUBLIC_API_URL: "not a url" }),
    ).toThrow("NEXT_PUBLIC_API_URL");
  });

  test("names every missing variable at once", () => {
    expect(() => parsePublicEnv({})).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL[\s\S]*NEXT_PUBLIC_SUPABASE_ANON_KEY[\s\S]*NEXT_PUBLIC_API_URL/,
    );
  });

  test("never prints a value", () => {
    expect(() =>
      parsePublicEnv({ ...GOOD, NEXT_PUBLIC_API_URL: "secret-looking-value" }),
    ).not.toThrow(/secret-looking-value/);
  });
});

describe("next.config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  test("fails the build when a public variable is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.resetModules();
    await expect(import("../next.config")).rejects.toThrow(
      "NEXT_PUBLIC_SUPABASE_URL",
    );
  });
});
