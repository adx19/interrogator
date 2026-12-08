import { describe, expect, test, vi } from "vitest";

import {
  ApiError,
  createApiClient,
  formatIst,
  formatLocal,
} from "../lib/apiClient";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function client(fetcher: typeof fetch, onUnauthorized = vi.fn()) {
  return {
    api: createApiClient({
      baseUrl: "https://api.example/",
      getToken: async () => "token-123",
      onUnauthorized,
      fetcher,
    }),
    onUnauthorized,
  };
}

describe("api client", () => {
  test("sends PATCH with a JSON body", async () => {
    const fetcher = vi.fn(async () => jsonResponse(200, { theme: "dark" }));
    const { api } = client(fetcher as unknown as typeof fetch);

    await api.request("/me/preferences", {
      method: "PATCH",
      body: { theme: "dark" },
    });

    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.example/me/preferences");
    expect(init.method).toBe("PATCH");
    expect(init.body).toBe(JSON.stringify({ theme: "dark" }));
  });

  test("sends the access token and parses JSON", async () => {
    const fetcher = vi.fn(async () => jsonResponse(200, { ok: true }));
    const { api } = client(fetcher as unknown as typeof fetch);

    const body = await api.request("/projects", {
      method: "POST",
      body: { name: "demo" },
    });

    expect(body).toEqual({ ok: true });
    const [url, init] = fetcher.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.example/projects");
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer token-123");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(init.body).toBe('{"name":"demo"}');
  });

  test("returns null for 204", async () => {
    const { api } = client(
      (async () => new Response(null, { status: 204 })) as typeof fetch,
    );

    expect(await api.request("/projects/1", { method: "DELETE" })).toBeNull();
  });

  test("uses the API's message for {code, message} errors", async () => {
    const { api } = client((async () =>
      jsonResponse(409, {
        code: "project_limit",
        message: "You can keep up to 5 projects. Delete one to add another.",
      })) as typeof fetch);

    const error = await api.request("/projects").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("project_limit");
    expect((error as ApiError).message).toBe(
      "You can keep up to 5 projects. Delete one to add another.",
    );
  });

  test("429 adds the reset time in IST", async () => {
    const { api } = client((async () =>
      jsonResponse(429, {
        code: "session_limit",
        message: "You have reached today's limit of 2 interviews.",
        reset_at: "2026-12-01T08:00:00+00:00",
      })) as typeof fetch);

    const error = (await api
      .request("/sessions")
      .catch((e: unknown) => e)) as ApiError;

    expect(error.message).toBe(
      "You have reached today's limit of 2 interviews. It resets at 1:30 pm IST on 1 Dec.",
    );
  });

  test("a server error without our shape gets a generic message", async () => {
    const { api } = client(
      (async () => new Response("<html>", { status: 502 })) as typeof fetch,
    );

    const error = (await api
      .request("/projects")
      .catch((e: unknown) => e)) as ApiError;

    expect(error.code).toBe("http_502");
    expect(error.message).toBe("Something went wrong. Try again later.");
  });

  test("a network failure gets a readable message", async () => {
    const { api } = client((async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch);

    const error = (await api
      .request("/projects")
      .catch((e: unknown) => e)) as ApiError;

    expect(error.code).toBe("network");
    expect(error.message).toBe(
      "Can't reach the server. Check your connection and try again.",
    );
  });

  test("401 calls onUnauthorized", async () => {
    const { api, onUnauthorized } = client((async () =>
      jsonResponse(401, {
        code: "unauthorized",
        message: "Missing or invalid access token.",
      })) as typeof fetch);

    await api.request("/projects").catch(() => undefined);

    expect(onUnauthorized).toHaveBeenCalledOnce();
  });
});

describe("formatIst", () => {
  test.each([
    ["2026-12-01T08:00:00Z", "1:30 pm IST on 1 Dec"],
    ["2026-11-30T18:30:00Z", "12:00 am IST on 1 Dec"],
    ["2026-07-15T06:45:00Z", "12:15 pm IST on 15 Jul"],
    ["2026-01-31T20:05:00Z", "1:35 am IST on 1 Feb"],
  ])("%s is %s", (iso, text) => {
    expect(formatIst(iso)).toBe(text);
  });
});

describe("formatLocal", () => {
  test.each([
    ["2026-12-01T08:00:00Z", "Asia/Kolkata", "1:30 pm on 1 Dec"],
    ["2026-12-01T08:00:00Z", "America/Los_Angeles", "12:00 am on 1 Dec"],
    // Summer: Pacific midnight is 07:00 UTC.
    ["2026-07-15T07:00:00Z", "America/Los_Angeles", "12:00 am on 15 Jul"],
    ["2026-07-15T07:00:00Z", "Europe/London", "8:00 am on 15 Jul"],
    ["2026-12-01T08:00:00Z", "Pacific/Auckland", "9:00 pm on 1 Dec"],
  ])("%s in %s is %s", (iso, zone, text) => {
    expect(formatLocal(iso, zone)).toBe(text);
  });
});
