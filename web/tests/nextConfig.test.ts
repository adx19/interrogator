import { expect, test } from "vitest";

import nextConfig from "../next.config";

test("next dev does not write extra rules files", () => {
  expect(nextConfig.agentRules).toBe(false);
});
