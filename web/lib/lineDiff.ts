import { diffArrays } from "diff";

export type DiffRow = {
  type: "same" | "add" | "remove";
  /** Line number in the original code; null for an added line. */
  oldLine: number | null;
  /** Line number in the edited code; null for a removed line. */
  newLine: number | null;
  text: string;
};

function toLines(text: string): string[] {
  const normal = text.replace(/\r\n?/g, "\n");
  if (normal === "") return [];
  return (normal.endsWith("\n") ? normal.slice(0, -1) : normal).split("\n");
}

/**
 * A line by line comparison of the starting code and the edited code. `changed` counts each
 * run of edited lines once, as the larger of the lines taken out and the lines put in, so
 * swapping one line reads "1 line changed".
 */
export function lineDiff(
  original: string,
  edited: string,
): { rows: DiffRow[]; changed: number } {
  const rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  let changed = 0;
  let removed = 0;
  let added = 0;
  const closeRun = () => {
    changed += Math.max(removed, added);
    removed = 0;
    added = 0;
  };

  for (const part of diffArrays(toLines(original), toLines(edited))) {
    for (const text of part.value) {
      if (part.removed) {
        rows.push({ type: "remove", oldLine: ++oldLine, newLine: null, text });
        removed++;
      } else if (part.added) {
        rows.push({ type: "add", oldLine: null, newLine: ++newLine, text });
        added++;
      } else {
        closeRun();
        rows.push({
          type: "same",
          oldLine: ++oldLine,
          newLine: ++newLine,
          text,
        });
      }
    }
  }
  closeRun();
  return { rows, changed };
}
