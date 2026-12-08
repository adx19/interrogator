// Session types from the API and the display helpers shared by the interview screens.
import { ROLE_TOPICS, topicLabel } from "./topics";

export type Role = "backend" | "frontend" | "fullstack" | "devops";
export type Level = "intern" | "junior" | "mid" | "senior";
export type Verdict = "pass" | "waitlist" | "fail";
export type Dimension =
  "correctness" | "specificity" | "trade_offs" | "failure_modes";

export const DIMENSIONS: Dimension[] = [
  "correctness",
  "specificity",
  "trade_offs",
  "failure_modes",
];
export const DIMENSION_LABELS: Record<Dimension, string> = {
  correctness: "Correctness",
  specificity: "Specificity",
  trade_offs: "Trade-offs",
  failure_modes: "Failure modes",
};

export const ROLES: { id: Role; name: string; tag: string; topics: string }[] =
  (
    [
      ["backend", "Backend", "API"],
      ["frontend", "Frontend", "UI"],
      ["fullstack", "Full-stack", "FS"],
      ["devops", "DevOps and cloud", "OPS"],
    ] as const
  ).map(([id, name, tag]) => ({
    id,
    name,
    tag,
    topics: ROLE_TOPICS[id].map(topicLabel).join(", "),
  }));

export const LEVELS: { id: Level; name: string; line: string }[] = [
  {
    id: "intern",
    name: "Intern",
    line: "What each part of your code does and why it is there.",
  },
  {
    id: "junior",
    name: "Junior",
    line: "How one part of your code works, step by step.",
  },
  {
    id: "mid",
    name: "Mid",
    line: "Trade-offs and failure modes, and what breaks under load.",
  },
  {
    id: "senior",
    name: "Senior",
    line: "System-level trade-offs, operability, cost and 10x scale.",
  },
];

export const roleName = (id: string) =>
  ROLES.find((r) => r.id === id)?.name ?? id;
export const levelName = (id: string) =>
  LEVELS.find((l) => l.id === id)?.name ?? id;
export const roleLevel = (role: string, level: string) =>
  `${roleName(role)} · ${levelName(level)}`;

export const VERDICT_LABEL: Record<Verdict, string> = {
  pass: "Pass",
  waitlist: "Waitlist",
  fail: "Fail",
};
export const VERDICT_COLOUR: Record<Verdict, string> = {
  pass: "var(--band-high)",
  waitlist: "var(--status-progress)",
  fail: "var(--status-failed)",
};

// quote is empty on a shared report: the public route never sends the judge's quotes.
export type Scored = { score: number; reason: string; quote: string };

export type ReportAnswer = {
  position: number;
  kind: string;
  topic: string;
  question: string;
  answer: string;
  scores: Record<Dimension, Scored>;
  flagged: boolean;
};

export type Report = {
  status: string;
  overall: number;
  topics: Record<string, number>;
  dimensions: Record<Dimension, number>;
  answers: ReportAnswer[];
  verdict: Verdict | null;
  verdict_reason: string | null;
  bugfix: number | null;
  to_pass: string | null; // what would move a Fail or Waitlist to Pass
};

export type Question = {
  id: string;
  position: number;
  kind: "standard" | "follow_up" | "bugfix";
  topic: string;
  text: string;
  file_path: string | null;
  buggy_code: string | null;
  symptom: string | null;
  follow_up?: number | null;
  cited?: { file_path: string; start_line: number; end_line: number }[];
};

export type SessionState = {
  id: string;
  project_id: string;
  project_name: string;
  created_at: string;
  questions_asked: number;
  topics: { id: string; state: "done" | "current" | "waiting" }[];
  role: Role;
  level: Level;
  status: "active" | "completed" | "abandoned";
  verdict: Verdict | null;
  verdict_reason: string | null;
  question: Question | null;
};

export type SessionSummary = {
  id: string;
  project_id: string;
  project_name: string;
  role: Role;
  level: Level;
  status: "active" | "completed" | "abandoned";
  created_at: string;
  overall: number | null;
  verdict: Verdict | null;
};

export type AnswerResult = {
  acknowledgement: string;
  question: Question | null;
  complete: boolean;
};

/** One answer's % on its own: the four scores out of 16. */
export const answerPercent = (answer: ReportAnswer) =>
  (DIMENSIONS.reduce((sum, d) => sum + answer.scores[d].score, 0) / 16) * 100;

export const MAX_QUESTIONS = 8;
export const MAX_FOLLOW_UPS = 2;

/** What GET /shared/{token} returns: the report without code, paths, quotes or names. */
export type SharedReport = {
  role: Role;
  level: Level;
  date: string; // YYYY-MM-DD, UTC
  verdict: Verdict;
  verdict_reason: string;
  to_pass: string | null;
  overall: number;
  topics: Record<string, number>;
  dimensions: Record<Dimension, number>;
  bugfix: number | null;
  answers: {
    position: number;
    kind: string;
    topic: string;
    question: string;
    answer: string;
    scores: Record<Dimension, { score: number; reason: string }>;
    flagged: boolean;
  }[];
};
