import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { ORT_FILES, ORT_PATHS } from "../lib/transcribe/config";
import { copyOrt } from "../scripts/copyOrt.mjs";

test("the runtime is loaded from our own domain, never a CDN", () => {
  for (const url of [ORT_PATHS.mjs, ORT_PATHS.wasm]) {
    expect(url.startsWith("/ort/")).toBe(true);
    expect(url).not.toMatch(/^[a-z]+:|\/\//i);
  }
});

test("the build step copies the runtime files from the installed package", () => {
  const out = mkdtempSync(join(tmpdir(), "ort-"));

  const copied: string[] = copyOrt(out);

  expect(copied.sort()).toEqual([...ORT_FILES].sort());
  for (const name of ORT_FILES) {
    expect(existsSync(join(out, name))).toBe(true);
    expect(statSync(join(out, name)).size).toBeGreaterThan(10_000);
  }
  expect(
    readFileSync(join(out, ORT_PATHS.mjs.split("/").pop() as string), "utf8"),
  ).toContain("wasm");
});

test("the files the page asks for are the files that are copied", () => {
  expect(ORT_FILES).toContain(ORT_PATHS.mjs.split("/").pop());
  expect(ORT_FILES).toContain(ORT_PATHS.wasm.split("/").pop());
});
