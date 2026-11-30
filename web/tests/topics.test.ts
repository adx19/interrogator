import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import { ROLE_TOPICS, TOPIC_LABELS } from "../lib/topics";

const TOPIC = /Topic\(\s*"(\w+)",\s*"([^"]+)",/g;

test("the topic labels match core/core/topics.py", () => {
  const source = readFileSync(
    join(__dirname, "../../core/core/topics.py"),
    "utf8",
  );
  // Sections start at '"backend": (' and so on; each holds that role's Topic(...) calls.
  const parts = source.split(/^ {4}"(\w+)": \($/m).slice(1);
  const roles: Record<string, string[]> = {};
  const labels: Record<string, string> = {};
  for (let i = 0; i < parts.length; i += 2) {
    roles[parts[i]] = [...parts[i + 1].matchAll(TOPIC)].map((m) => m[1]);
  }
  for (const match of source.matchAll(TOPIC)) labels[match[1]] = match[2];

  expect(Object.keys(labels)).toHaveLength(21);
  expect(TOPIC_LABELS).toEqual({ ...labels, bugfix: "Bug fixing" });
  expect(ROLE_TOPICS).toEqual(roles);
});
