import { expect, test } from "vitest";

import { MAX_ZIP_BYTES, checkZip } from "../lib/zipCheck";

const file = (name: string, size: number, type = "application/zip") => ({
  name,
  size,
  type,
});

test("a zip under 50 MB passes", () => {
  expect(checkZip(file("project.zip", 1024))).toBeNull();
  expect(checkZip(file("PROJECT.ZIP", MAX_ZIP_BYTES))).toBeNull();
  expect(
    checkZip(file("project.zip", 10, "application/x-zip-compressed")),
  ).toBeNull();
  expect(checkZip(file("project.zip", 10, ""))).toBeNull(); // some systems send no type
});

test("50 MB is 50 x 1024 x 1024 bytes, like the worker", () => {
  expect(MAX_ZIP_BYTES).toBe(52_428_800);
});

test("too large", () => {
  expect(checkZip(file("project.zip", MAX_ZIP_BYTES + 1))).toBe(
    "This file is larger than 50 MB.",
  );
});

test("wrong type", () => {
  expect(checkZip(file("project.tar.gz", 10, "application/gzip"))).toBe(
    "Choose a .zip file.",
  );
  expect(checkZip(file("project.zip", 10, "text/plain"))).toBe(
    "Choose a .zip file.",
  );
  expect(checkZip(file("zip", 10))).toBe("Choose a .zip file.");
});

test("empty", () => {
  expect(checkZip(file("project.zip", 0))).toBe("This file is empty.");
});
