/* eslint-disable @typescript-eslint/no-unused-expressions -- this script reports with `ok ? pass() : fail()` lines */
// A smoke test of the deployed site, for after a deploy: node scripts/liveSmoke.mjs <site URL>
// (with PLAYWRIGHT_BROWSERS_PATH=0). It only opens public pages, signs in nowhere and writes
// nothing: each page must load styled, without console errors, and the API its code points
// at must answer /health.
import { chromium } from "@playwright/test";

const site = process.argv[2]?.replace(/\/$/, "");
if (!site) {
  console.error("Usage: node scripts/liveSmoke.mjs <site URL>");
  process.exit(2);
}

const PAGES = [
  ["/", "Sit the interview before the interview."],
  ["/privacy", "Data notice"],
  ["/signin", "Sign in to Interrogator"],
];

const browser = await chromium.launch();
let failed = 0;
const fail = (message) => {
  failed++;
  console.log(`FAIL  ${message}`);
};
const pass = (message) => console.log(`ok    ${message}`);
let apiBase = null;

// The API address is inlined in the app's JavaScript; read it from there.
async function findApi(r) {
  if (
    apiBase ||
    !r.url().includes("/_next/static/") ||
    !r.url().endsWith(".js")
  )
    return;
  const found = (await r.text().catch(() => "")).match(
    /https:\/\/[a-z0-9-]+\.onrender\.com/,
  );
  if (found) apiBase = found[0];
}

for (const [path, heading] of PAGES) {
  const page = await browser.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", findApi);
  const response = await page.goto(site + path, { waitUntil: "networkidle" });
  if (response?.status() !== 200) fail(`${path}: HTTP ${response?.status()}`);
  else pass(`${path}: HTTP 200`);

  const shown = await page
    .getByRole("heading", { level: 1, name: heading })
    .isVisible();
  shown
    ? pass(`${path}: shows "${heading}"`)
    : fail(`${path}: heading "${heading}" not visible`);

  const style = await page.evaluate(() => ({
    sheets: document.styleSheets.length,
    bg: getComputedStyle(document.body).backgroundColor,
    font: getComputedStyle(document.querySelector("h1")).fontFamily,
    theme: document.documentElement.dataset.theme,
  }));
  style.sheets > 0 &&
  style.bg !== "rgba(0, 0, 0, 0)" &&
  /Space Grotesk/.test(style.font) &&
  style.theme
    ? pass(`${path}: styled (theme ${style.theme}, heading font ok)`)
    : fail(`${path}: looks unstyled ${JSON.stringify(style)}`);

  errors.length === 0
    ? pass(`${path}: no console errors`)
    : fail(`${path}: console errors: ${errors.join(" | ")}`);
  await page.close();
}

const protectedPage = await browser.newPage();
protectedPage.on("response", findApi);
await protectedPage.goto(site + "/projects", { waitUntil: "networkidle" });
await protectedPage.waitForURL(/\/signin$/, { timeout: 15000 }).then(
  () => pass("/projects: a signed-out visitor is sent to sign-in"),
  () => fail("/projects: a signed-out visitor was not sent to sign-in"),
);
await protectedPage.close();

if (!apiBase) fail("could not find the API address in the site's code");
else {
  const health = await fetch(`${apiBase}/health`, {
    signal: AbortSignal.timeout(90000),
  }).catch((e) => e);
  health instanceof Response && health.status === 200
    ? pass(`API /health answers (${(await health.text()).trim()})`)
    : fail(
        `API /health: ${health instanceof Response ? health.status : health.message}`,
      );
  const docs = await fetch(`${apiBase}/docs`).catch(() => null);
  docs?.status === 404
    ? pass("API /docs is off (404)")
    : fail(`API /docs answered ${docs?.status}`);
  const me = await fetch(`${apiBase}/me`).catch(() => null);
  me?.status === 401
    ? pass("API /me needs a sign-in (401)")
    : fail(`API /me answered ${me?.status}`);
}

await browser.close();
console.log(failed === 0 ? "\nAll good." : `\n${failed} problem(s).`);
process.exit(failed === 0 ? 0 : 1);
