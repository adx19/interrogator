// Fakes for the smoke tests: the API and Supabase answered by route interception, a
// signed-in session in localStorage, and a console-error collector. Nothing leaves the machine.
import { type Page, type Route, expect, test } from "@playwright/test";

const API = "http://api.test";
const SUPABASE = "https://test-project.supabase.co";
export const SHOTS = "test-results/screens";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, PATCH, DELETE",
};

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const project = (
  id: string,
  name: string,
  status: string,
  extra: object = {},
) => ({
  id,
  name,
  source_type: "github",
  source_url: `https://github.com/octo/${name}`,
  commit_sha: null,
  status,
  error: null,
  files_kept: 0,
  files_skipped: 0,
  secret_files_skipped: 0,
  secrets_redacted: 0,
  created_at: minutesAgo(1),
  chunks: 0,
  ...extra,
});

export const PROJECTS = [
  project("p-ready", "shop-api", "ready", {
    commit_sha: "0123456789abcdef0123456789abcdef01234567",
    files_kept: 54,
    files_skipped: 7,
    secret_files_skipped: 1,
    secrets_redacted: 3,
    chunks: 298,
    created_at: "2026-11-28T09:00:00+00:00",
  }),
  project("p-embedding", "portfolio", "embedding", {
    commit_sha: "89abcdef0123456789abcdef0123456789abcdef",
    files_kept: 12,
    files_skipped: 2,
  }),
  project("p-failed", "old-blog", "failed", {
    error: "This repository was not found or is private.",
    created_at: "2026-11-27T09:00:00+00:00",
  }),
  project("p-queued", "notes-app", "queued", {
    source_type: "zip",
    source_url: null,
    created_at: minutesAgo(10),
  }),
];

const summary = (
  id: string,
  status: string,
  overall: number | null,
  verdict: string | null,
) => ({
  id,
  project_id: "p-ready",
  project_name: "shop-api",
  role: "backend",
  level: "mid",
  status,
  created_at: "2026-11-30T09:00:00+00:00",
  overall,
  verdict,
});

export const SESSIONS = [
  summary("s-active", "active", 62.5, null),
  summary("s-done", "completed", 78.1, "pass"),
  summary("s-gone", "abandoned", 40, null),
];

const QUESTION = {
  id: "q2",
  position: 2,
  kind: "standard",
  topic: "caching",
  text: "How does app/cache.py decide when a cached project list is stale?",
  file_path: null,
  buggy_code: null,
  symptom: null,
  follow_up: null,
  cited: [{ file_path: "app/cache.py", start_line: 12, end_line: 40 }],
};

const BUGFIX = {
  id: "q8",
  position: 8,
  kind: "bugfix",
  topic: "bugfix",
  text: "Some inputs that should be turned away get through. Fix the bug in the code below.",
  file_path: "app/limits.py",
  buggy_code:
    "def can_create(today, total):\n    if today < 5:\n        return True\n    return False",
  symptom: "Some inputs that should be turned away get through.",
  follow_up: null,
  cited: [],
};

const state = (
  id: string,
  status: string,
  question: object | null,
  extra: object = {},
) => ({
  id,
  project_id: "p-ready",
  project_name: "shop-api",
  created_at: minutesAgo(7),
  questions_asked: 2,
  topics: [
    { id: "api_design", state: "done" },
    { id: "caching", state: "current" },
    { id: "failure_handling", state: "waiting" },
    { id: "bugfix", state: "waiting" },
  ],
  role: "backend",
  level: "mid",
  status,
  verdict: null,
  verdict_reason: null,
  question,
  ...extra,
});

const scores = (c: number, s: number, t: number, f: number) => ({
  correctness: {
    score: c,
    reason: "Names the row lock but not when it is released.",
    quote: "It locks the row",
  },
  specificity: {
    score: s,
    reason: "Points at claim in core/queue.py.",
    quote: "It locks the row",
  },
  trade_offs: {
    score: t,
    reason: "Does not weigh skipping against waiting.",
    quote: "",
  },
  failure_modes: {
    score: f,
    reason: "Misses a worker dying mid-job.",
    quote: "",
  },
});

const report = (
  status: string,
  verdict: string | null,
  reason: string | null,
  answered = 2, // a running session's report holds only the answered questions
) => ({
  status,
  overall: 78.1,
  topics: { api_design: 87.5, caching: 68.8 },
  dimensions: {
    correctness: 3.5,
    specificity: 3,
    trade_offs: 2.5,
    failure_modes: 3,
  },
  answers: [
    {
      position: 1,
      kind: "standard",
      topic: "api_design",
      question:
        "How does create_project in api/routes.py stop a sixth project?",
      answer: "It locks the row and counts the projects before inserting.",
      scores: scores(4, 4, 3, 3),
      flagged: false,
    },
    {
      position: 2,
      kind: "standard",
      topic: "caching",
      question: QUESTION.text,
      answer: "It locks the row while it reads the timestamp.",
      scores: scores(3, 2, 2, 3),
      flagged: true,
    },
  ].slice(0, answered),
  verdict,
  verdict_reason: reason,
  bugfix: status === "completed" ? 62.5 : null,
  to_pass: null as string | null,
});

const STATES: Record<string, object> = {
  "s-active": state("s-active", "active", QUESTION),
  "s-bugfix": state("s-bugfix", "active", BUGFIX, {
    topics: [
      { id: "api_design", state: "done" },
      { id: "bugfix", state: "current" },
    ],
  }),
  "s-busy": state("s-busy", "active", null),
  "s-done": state("s-done", "completed", null, {
    verdict: "pass",
    verdict_reason: "Pass: overall score 78%, every topic at 55% or above.",
  }),
  "s-gone": state("s-gone", "abandoned", null),
  "s-wait": state("s-wait", "completed", null, {
    verdict: "waitlist",
    verdict_reason: "Waitlist: overall score 68% is between 55% and 75%.",
  }),
};

const REPORTS: Record<string, object> = {
  "s-active": report("active", null, null, 1),
  "s-bugfix": report("active", null, null, 1),
  "s-busy": report("active", null, null, 1),
  "s-done": report(
    "completed",
    "pass",
    "Pass: overall score 78%, every topic at 55% or above.",
  ),
  "s-gone": report("abandoned", null, null),
  "s-wait": {
    ...report(
      "completed",
      "waitlist",
      "Waitlist: overall score 68% is between 55% and 75%.",
    ),
    overall: 68.4,
    to_pass:
      "To move to Pass: raise your overall score to 75% or higher (now 68%) and raise Caching to 55% or higher (now 45%).",
  },
};

const LIVE_TOPICS = [
  "api_design",
  "caching",
  "failure_handling",
  "concurrency_jobs",
];

/** A session that really counts: each answer moves to the next question, the 8th ends it. */
function liveSession() {
  const answers: { question: string; answer: string }[] = [];
  let abandoned = false;
  const question = () => {
    const position = answers.length + 1;
    return {
      ...QUESTION,
      id: `live-q${position}`,
      position,
      topic: LIVE_TOPICS[(position - 1) % LIVE_TOPICS.length],
      text: `Live question ${position}: what does this part of the code do?`,
    };
  };
  const done = () => abandoned || answers.length >= 8;
  return {
    abandoned: () => abandoned,
    abandon: () => {
      abandoned = true;
    },
    answered: () => answers.length,
    record: (text: string) => {
      answers.push({ question: question().text, answer: text });
    },
    state: () =>
      state(
        "s-live",
        abandoned ? "abandoned" : answers.length >= 8 ? "completed" : "active",
        done() ? null : question(),
        { questions_asked: answers.length + 1 },
      ),
    report: () => ({
      ...report(
        abandoned ? "abandoned" : done() ? "completed" : "active",
        done() && !abandoned ? "pass" : null,
        done() && !abandoned
          ? "Pass: overall score 78%, every topic at 55% or above."
          : null,
        0,
      ),
      answers: answers.map((a, index) => ({
        position: index + 1,
        kind: "standard",
        topic: LIVE_TOPICS[index % LIVE_TOPICS.length],
        question: a.question,
        answer: a.answer,
        scores: scores(3, 3, 3, 3),
        flagged: false,
      })),
    }),
  };
}

export const SHARE_TOKEN = "S".repeat(43);
const dim = (score: number) => ({ score, reason: "A reason from the judge." });
const SHARED = {
  role: "backend",
  level: "mid",
  date: "2026-12-07",
  verdict: "waitlist",
  verdict_reason: "Waitlist: overall score 62% is between 55% and 75%.",
  to_pass: "To move to Pass: raise your overall score to 75% or higher.",
  overall: 62.5,
  topics: { api_design: 75, caching: 50 },
  dimensions: {
    correctness: 3,
    specificity: 2.5,
    trade_offs: 2,
    failure_modes: 2.5,
  },
  bugfix: 25,
  answers: [
    {
      position: 1,
      kind: "standard",
      topic: "caching",
      question: "Why is the cache cleared on write?",
      answer: "To keep it fresh.",
      scores: {
        correctness: dim(3),
        specificity: dim(2),
        trade_offs: dim(2),
        failure_modes: dim(3),
      },
      flagged: false,
    },
  ],
};

export type Fakes = { projects?: object[]; sessionsToday?: number };

export async function fakeBackends(
  page: Page,
  { projects = PROJECTS, sessionsToday = 1 }: Fakes = {},
) {
  const live = liveSession();
  let shared = false;
  await page.route(`${SUPABASE}/**`, (route) =>
    route.fulfill({ status: 200, headers: CORS, json: {} }),
  );
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const reply = (json: unknown, status = 200) =>
      route.fulfill({ status, headers: CORS, json });
    if (path === "/me")
      return reply({
        user_id: "user-1",
        display_name: "Abhijit P",
        email: "dev@example.com",
        provider: "github",
        preferences: {
          theme: "system",
          default_role: "backend",
          default_level: "junior",
        },
        usage: { sessions_today: sessionsToday, sessions_limit: 2 },
      });
    if (path === "/me/stats")
      return reply({
        interviews_done: 7,
        average_score: 66.4,
        latest_verdict: "waitlist",
        weakest_topic: "caching",
      });
    if (path === "/me/deletion-request" && method === "POST")
      return reply({ requested: true }, 202);
    if (path === "/me/preferences" && method === "PATCH")
      return reply({
        theme: "system",
        default_role: "backend",
        default_level: "junior",
        ...request.postDataJSON(),
      });
    if (path === "/usage")
      return reply({
        sessions_today: sessionsToday,
        sessions_limit: 2,
        llm_calls_today: 137,
        llm_calls_limit: 400,
        projects_today: 3,
        projects_today_limit: 5,
        projects_kept: 4,
        projects_kept_limit: 5,
        reset_at: "2026-12-01T08:00:00+00:00",
      });
    if (path === "/projects" && method === "POST")
      return reply(PROJECTS[3], 202);
    if (path === "/projects") return reply(projects);
    if (path === "/sessions" && method === "GET") {
      const filter = url.searchParams.get("project_id");
      return reply(SESSIONS.filter((s) => !filter || s.project_id === filter));
    }
    if (path === "/sessions" && method === "POST")
      return reply({ session_id: "s-active", question: QUESTION }, 201);
    if (path.startsWith("/sessions/s-live")) {
      if (path === "/sessions/s-live") return reply(live.state());
      if (path.endsWith("/report")) return reply(live.report());
      if (path.endsWith("/abandon")) {
        live.abandon();
        return route.fulfill({ status: 204, headers: CORS });
      }
      if (path.endsWith("/answers")) {
        const text = String(request.postDataJSON()?.text ?? "");
        if (!text.trim())
          return reply(
            { code: "invalid_request", message: "The request is not valid." },
            422,
          );
        live.record(text);
        const complete = live.answered() >= 8;
        return reply({
          acknowledgement: "Answer recorded.",
          question: complete ? null : live.state().question,
          complete,
        });
      }
    }
    if (/^\/sessions\/[\w-]+\/share$/.test(path)) {
      if (method === "GET") return reply({ active: shared });
      if (method === "DELETE") {
        shared = false;
        return route.fulfill({ status: 204, headers: CORS });
      }
      if (shared) return reply({ exists: true });
      shared = true;
      return reply({ token: SHARE_TOKEN }, 201);
    }
    if (path === "/shared") {
      if (request.headers()["x-share-token"] === SHARE_TOKEN)
        return reply(SHARED);
      return reply(
        {
          code: "not_found",
          message: "This link does not exist or was turned off.",
        },
        404,
      );
    }
    const session = path.match(/^\/sessions\/([\w-]+)(\/\w+)?$/);
    if (session) {
      const [, id, action] = session;
      if (!action) return reply(STATES[id]);
      if (action === "/report") return reply(REPORTS[id]);
      if (action === "/abandon")
        return route.fulfill({ status: 204, headers: CORS });
      if (action === "/continue" && id === "s-busy")
        return reply(
          {
            code: "busy",
            message: "The interviewer is busy. Try again in a minute.",
          },
          503,
        );
      if (action === "/continue")
        return reply({
          acknowledgement: "",
          question: QUESTION,
          complete: false,
        });
      if (action === "/answers")
        return reply({
          acknowledgement: "Answer recorded.",
          question: QUESTION,
          complete: false,
        });
    }
    const found = projects.find(
      (p) => path === `/projects/${(p as { id: string }).id}`,
    );
    if (found)
      return method === "DELETE"
        ? route.fulfill({ status: 204, headers: CORS })
        : reply(found);
    return reply({ code: "not_found", message: "Not found." }, 404);
  });
}

export async function signIn(page: Page) {
  await page.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem(
      "sb-test-project-auth-token",
      JSON.stringify({
        access_token: "test-token",
        refresh_token: "test-refresh",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: now + 3600,
        user: {
          id: "user-1",
          aud: "authenticated",
          role: "authenticated",
          email: "dev@example.com",
          app_metadata: {},
          user_metadata: {},
          created_at: "2026-11-30T00:00:00Z",
        },
      }),
    );
  });
}

let allowed: RegExp | null = null;

/** Lets the current test log one expected console error (a faked failure). */
export function allowConsoleError(pattern: RegExp) {
  allowed = pattern;
}

/** Fails each test that logged a console error or threw on the page. */
export function failOnConsoleErrors() {
  let errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors = [];
    allowed = null;
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
  });
  test.afterEach(() => {
    const unexpected = errors.filter((text) => !allowed?.test(text));
    expect(unexpected, "console errors").toEqual([]);
  });
}

/** Presses Tab until the element has focus (keyboard-only navigation). */
export async function tabTo(
  page: Page,
  role: "button" | "checkbox" | "textbox",
  name: string,
) {
  const target = page.getByRole(role, { name, exact: true }).first();
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab never reached ${name}`);
}
