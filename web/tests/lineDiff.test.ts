import { describe, expect, test } from "vitest";

import { lineDiff } from "../lib/lineDiff";

const CODE = [
  "def refundable_amount(payment, refunds):",
  "    captured = payment.captured_amount",
  "    already = sum(r.amount for r in refunds)",
  "    remaining = captured - already",
  "    if remaining < 0:",
  '        return Decimal("0")',
  "    return remaining",
].join("\n");

const summary = (rows: ReturnType<typeof lineDiff>["rows"]) =>
  rows.map((r) => `${r.type}:${r.oldLine ?? "-"}:${r.newLine ?? "-"}`);

describe("unchanged code", () => {
  test("every line is the same, with matching numbers, and nothing changed", () => {
    const diff = lineDiff(CODE, CODE);

    expect(diff.changed).toBe(0);
    expect(diff.rows).toHaveLength(7);
    expect(diff.rows.every((r) => r.type === "same")).toBe(true);
    expect(diff.rows.map((r) => [r.oldLine, r.newLine])).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((n) => [n, n]),
    );
  });

  test("windows line endings and a final newline make no difference", () => {
    const diff = lineDiff(CODE.replace(/\n/g, "\r\n"), CODE + "\n");

    expect(diff.changed).toBe(0);
    expect(diff.rows).toHaveLength(7); // no phantom empty last line
  });

  test("empty against empty has no rows", () => {
    expect(lineDiff("", "")).toEqual({ rows: [], changed: 0 });
  });
});

describe("a one-line change", () => {
  const edited = CODE.replace("remaining < 0", "remaining <= 0");

  test("shows the old line removed and the new one added, in place", () => {
    const { rows, changed } = lineDiff(CODE, edited);

    expect(changed).toBe(1);
    expect(summary(rows)).toEqual([
      "same:1:1",
      "same:2:2",
      "same:3:3",
      "same:4:4",
      "remove:5:-",
      "add:-:5",
      "same:6:6",
      "same:7:7",
    ]);
    expect(rows[4].text).toBe("    if remaining < 0:");
    expect(rows[5].text).toBe("    if remaining <= 0:");
  });

  test("a change of indentation only is still a change", () => {
    const { changed } = lineDiff("a\n  b\nc", "a\n    b\nc");
    expect(changed).toBe(1);
  });
});

describe("a fully deleted file", () => {
  test("every line is removed and there are no new line numbers", () => {
    const { rows, changed } = lineDiff(CODE, "");

    expect(changed).toBe(7);
    expect(rows).toHaveLength(7);
    expect(rows.every((r) => r.type === "remove" && r.newLine === null)).toBe(
      true,
    );
    expect(rows.map((r) => r.oldLine)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test("a file with only blank text counts as deleted", () => {
    const { rows } = lineDiff("a\nb", "\n\n");
    expect(rows.filter((r) => r.type === "remove")).toHaveLength(2);
  });
});

describe("other edits", () => {
  test("added lines get new numbers and the old numbers skip them", () => {
    const { rows, changed } = lineDiff("a\nc", "a\nb\nc");

    expect(changed).toBe(1);
    expect(summary(rows)).toEqual(["same:1:1", "add:-:2", "same:2:3"]);
  });

  test("a start from nothing is all additions", () => {
    const { rows, changed } = lineDiff("", "x\ny");

    expect(changed).toBe(2);
    expect(summary(rows)).toEqual(["add:-:1", "add:-:2"]);
  });

  test("changing three lines into two counts the larger side once", () => {
    const { changed } = lineDiff("a\nb\nc\nd", "a\nX\nY\nd");
    expect(changed).toBe(2);
  });

  test("two separate edits are counted separately", () => {
    const { changed } = lineDiff("a\nb\nc\nd\ne", "a\nB\nc\nD\ne");
    expect(changed).toBe(2);
  });

  test("a large file is compared quickly", () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join("\n");
    const started = performance.now();

    const { changed } = lineDiff(big, big.replace("line 1500", "changed"));

    expect(changed).toBe(1);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
