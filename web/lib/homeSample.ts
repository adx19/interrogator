// The sample data on the Home page. One place, so the hero chip and the sample report
// always tell the same story. None of it is a real result.
import type { Verdict } from "./sessions";

export const SAMPLE_VERDICT: Verdict = "waitlist";
export const SAMPLE_OVERALL = 68;
export const SAMPLE_REASON =
  "Strong on caching, but the answers about failure handling stayed general and named no part of the code.";
export const SAMPLE_TOPICS: { label: string; percent: number }[] = [
  { label: "Caching", percent: 82 },
  { label: "API design", percent: 71 },
  { label: "Failure handling", percent: 52 },
];
