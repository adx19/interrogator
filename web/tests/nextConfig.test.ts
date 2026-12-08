import { expect, test } from "vitest";

import nextConfig from "../next.config";

test("next dev does not write extra rules files", () => {
  expect(nextConfig.agentRules).toBe(false);
});

test("a shared report page is noindex and sends no referrer", async () => {
  const rules = await nextConfig.headers?.();
  const shared = rules?.find((rule) => rule.source === "/r/:token");
  const headers = Object.fromEntries(
    (shared?.headers ?? []).map((h) => [h.key, h.value]),
  );
  expect(headers["X-Robots-Tag"]).toBe("noindex, nofollow");
  expect(headers["Referrer-Policy"]).toBe("no-referrer");
});
