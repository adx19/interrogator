import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");
const flat = css.replace(/\s+/g, " ");

/** The declarations of the first rule whose selector list contains `selector`. */
function block(selector: string): Record<string, string> {
  for (const rule of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = rule[1].split(",").map((part) => part.trim());
    if (!selectors.includes(selector)) continue;
    const out: Record<string, string> = {};
    for (const m of rule[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      out[m[1]] = m[2].trim().toLowerCase(); // Prettier writes hex in lower case
    }
    return out;
  }
  return {};
}

// The approved design tokens (redesign/PLAN.md).
const LIGHT = {
  "--bg": "#F5F6F7",
  "--surface": "#FFFFFF",
  "--surface-2": "#F0F2F4",
  "--border": "#DCE0E4",
  "--text": "#14171A",
  "--text-muted": "#586069",
  "--accent": "#0F766E",
  "--on-accent": "#FFFFFF",
  "--pass": "#15803D",
  "--waitlist": "#B45309",
  "--fail": "#B91C1C",
};
const DARK = {
  "--bg": "#101214",
  "--surface": "#171A1D",
  "--surface-2": "#1E2226",
  "--border": "#2B3035",
  "--text": "#E7EAEC",
  "--text-muted": "#9BA4AC",
  "--accent": "#2DD4BF",
  "--on-accent": "#04201C",
  "--pass": "#4ADE80",
  "--waitlist": "#FBBF24",
  "--fail": "#F87171",
};

const lower = (o: Record<string, string>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toLowerCase()]));

describe("design tokens", () => {
  test("light theme values", () => {
    expect(block(':root[data-theme="light"]')).toMatchObject(lower(LIGHT));
  });
  test("dark theme values", () => {
    expect(block(':root[data-theme="dark"]')).toMatchObject(lower(DARK));
  });
  test("dark is also the value when no theme is set", () => {
    expect(css).toContain(':root,\n:root[data-theme="dark"],\n.theme-dark {');
  });
  test("a .theme-dark scope uses the dark values inside a light page", () => {
    expect(block(".theme-dark")).toMatchObject(lower(DARK));
  });
  test("radius is 8 px for controls and 12 px for cards", () => {
    expect(css).toMatch(/--radius-control:\s*8px/);
    expect(css).toMatch(/--radius-card:\s*12px/);
  });
  test("fonts are Space Grotesk, DM Sans and JetBrains Mono", () => {
    expect(flat).toContain("--font-heading: var(--font-space-grotesk)");
    expect(flat).toContain("--font-sans: var(--font-dm-sans)");
    expect(flat).toContain("--font-mono: var(--font-jetbrains-mono)");
  });
});
