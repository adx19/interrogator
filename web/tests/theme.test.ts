import { describe, expect, test } from "vitest";

import {
  THEME_INIT_SCRIPT,
  THEME_KEY,
  parseTheme,
  resolveTheme,
} from "../lib/theme";

describe("parseTheme", () => {
  test("keeps the three valid choices", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("system");
  });
  test("anything else means system", () => {
    expect(parseTheme(null)).toBe("system");
    expect(parseTheme("")).toBe("system");
    expect(parseTheme("Dark")).toBe("system");
    expect(parseTheme("<script>")).toBe("system");
  });
});

describe("resolveTheme", () => {
  test("system follows the device", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
  test("an explicit choice ignores the device", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

/** Runs the inline script the way the browser does, before React exists. */
function runInitScript(opts: {
  stored?: string | null;
  systemDark: boolean;
  storageThrows?: boolean;
}): string | undefined {
  const dataset: Record<string, string> = {};
  const fakeWindow = {
    localStorage: {
      getItem(key: string) {
        if (opts.storageThrows) throw new Error("blocked");
        return key === THEME_KEY ? (opts.stored ?? null) : null;
      },
    },
    matchMedia: () => ({ matches: opts.systemDark }),
  };
  const fakeDocument = { documentElement: { dataset } };
  new Function("window", "document", THEME_INIT_SCRIPT)(
    fakeWindow,
    fakeDocument,
  );
  return dataset.theme;
}

describe("the no-flash script", () => {
  test("applies a saved dark choice", () => {
    expect(runInitScript({ stored: "dark", systemDark: false })).toBe("dark");
  });
  test("a saved light choice beats a dark device", () => {
    expect(runInitScript({ stored: "light", systemDark: true })).toBe("light");
  });
  test("with nothing saved it follows the device", () => {
    expect(runInitScript({ systemDark: true })).toBe("dark");
    expect(runInitScript({ systemDark: false })).toBe("light");
  });
  test("a garbage value is treated as system", () => {
    expect(runInitScript({ stored: "purple", systemDark: false })).toBe(
      "light",
    );
  });
  test("blocked storage falls back to the device", () => {
    expect(runInitScript({ storageThrows: true, systemDark: true })).toBe(
      "dark",
    );
  });
});
