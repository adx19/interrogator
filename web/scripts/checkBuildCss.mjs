// Guards the production build: the signin page must link a stylesheet that really
// contains Tailwind output and the design tokens. Run after `next build`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function checkBuildCss(nextDir) {
  const page = "signin.html";
  const html = readFileSync(join(nextDir, "server/app", page), "utf8");
  const hrefs = [
    ...html.matchAll(
      /<link[^>]*rel="stylesheet"[^>]*href="\/_next\/([^"]+\.css)"/g,
    ),
  ].map((m) => m[1]);
  if (hrefs.length === 0) return [`${page} links no stylesheet`];
  const problems = [];
  let css = "";
  for (const href of hrefs) {
    const file = join(nextDir, href);
    if (!existsSync(file)) problems.push(`${href} is missing from the build`);
    else css += readFileSync(file, "utf8");
  }
  if (
    problems.length === 0 &&
    !(css.includes(".flex{") && css.includes("var(--surface)"))
  ) {
    problems.push("the stylesheet has no Tailwind classes or design tokens");
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkBuildCss(join(process.cwd(), ".next"));
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log("build css ok");
}
