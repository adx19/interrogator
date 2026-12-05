import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

import { checkBuildCss } from "../scripts/checkBuildCss.mjs";

const GOOD_CSS =
  ".bg-surface{background-color:var(--surface)}.flex{display:flex}";

function fakeBuild(html: string, css: string | null): string {
  const dir = mkdtempSync(join(tmpdir(), "buildcss-"));
  mkdirSync(join(dir, "server/app"), { recursive: true });
  mkdirSync(join(dir, "static/chunks"), { recursive: true });
  writeFileSync(join(dir, "server/app/signin.html"), html);
  if (css !== null) writeFileSync(join(dir, "static/chunks/a.css"), css);
  return dir;
}

const LINK =
  '<link rel="stylesheet" href="/_next/static/chunks/a.css" data-precedence="next"/>';

test("passes when the page links a stylesheet with Tailwind classes", () => {
  expect(checkBuildCss(fakeBuild(`<html>${LINK}</html>`, GOOD_CSS))).toEqual(
    [],
  );
});

test("fails when the page links no stylesheet", () => {
  expect(checkBuildCss(fakeBuild("<html></html>", GOOD_CSS))).toEqual([
    "signin.html links no stylesheet",
  ]);
});

test("fails when the linked stylesheet file is missing", () => {
  expect(checkBuildCss(fakeBuild(`<html>${LINK}</html>`, null))[0]).toMatch(
    /missing/,
  );
});

test("fails when the stylesheet has no Tailwind classes", () => {
  const problems = checkBuildCss(
    fakeBuild(`<html>${LINK}</html>`, "body{margin:0}"),
  );
  expect(problems[0]).toMatch(/Tailwind/);
});
