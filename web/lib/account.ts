import type { Level, Role, Verdict } from "./sessions";
import type { ThemeChoice } from "./theme";

export type Preferences = {
  theme: ThemeChoice;
  default_role: Role | null;
  default_level: Level | null;
};

/** GET /me */
export type Me = {
  user_id: string;
  display_name: string | null;
  email: string | null;
  provider: string | null;
  preferences: Preferences;
  usage: { sessions_today: number; sessions_limit: number };
};

/** GET /me/stats: every field is empty for a user with no finished interviews. */
export type Stats = {
  interviews_done: number;
  average_score: number | null;
  latest_verdict: Verdict | null;
  weakest_topic: string | null;
};

const PROVIDERS: Record<string, string> = {
  github: "GitHub",
  google: "Google",
  email: "email",
};

export const providerLine = (provider: string | null) =>
  provider ? `Signed in with ${PROVIDERS[provider] ?? provider}` : "Signed in";

export const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;
