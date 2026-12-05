export type Usage = { sessions_today: number; sessions_limit: number };

/** Interviews the user can still start today. */
export function interviewsLeft(usage: Usage): number {
  return Math.max(0, usage.sessions_limit - usage.sessions_today);
}
