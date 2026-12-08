// A small client for our API: adds the access token and turns errors into readable messages.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Options = {
  baseUrl: string;
  getToken: () => Promise<string | null>;
  onUnauthorized: () => void;
  fetcher?: typeof fetch;
};

type RequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const IST_OFFSET_MINUTES = 5 * 60 + 30; // India has no daylight saving time

/** "1:30 pm IST on 1 Dec" for a UTC timestamp. */
export function formatIst(iso: string): string {
  const ist = new Date(new Date(iso).getTime() + IST_OFFSET_MINUTES * 60_000);
  const hours = ist.getUTCHours();
  const minutes = String(ist.getUTCMinutes()).padStart(2, "0");
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const suffix = hours < 12 ? "am" : "pm";
  return `${hour12}:${minutes} ${suffix} IST on ${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]}`;
}

async function errorFrom(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not our JSON shape (a proxy page, for example).
  }
  if (body && typeof body === "object" && "code" in body && "message" in body) {
    const {
      code,
      message,
      reset_at: resetAt,
    } = body as {
      code: string;
      message: string;
      reset_at?: string;
    };
    const text = resetAt
      ? `${message} It resets at ${formatIst(resetAt)}.`
      : message;
    return new ApiError(response.status, code, text);
  }
  return new ApiError(
    response.status,
    `http_${response.status}`,
    "Something went wrong. Try again later.",
  );
}

export function createApiClient({
  baseUrl,
  getToken,
  onUnauthorized,
  fetcher,
}: Options) {
  const base = baseUrl.replace(/\/+$/, "");

  async function request<T = unknown>(
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const headers = new Headers();
    const token = await getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (options.body !== undefined)
      headers.set("Content-Type", "application/json");
    for (const [name, value] of Object.entries(options.headers ?? {}))
      headers.set(name, value);
    let response: Response;
    try {
      response = await (fetcher ?? fetch)(`${base}${path}`, {
        method: options.method ?? "GET",
        headers,
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      });
    } catch {
      throw new ApiError(
        0,
        "network",
        "Can't reach the server. Check your connection and try again.",
      );
    }
    if (response.status === 401) onUnauthorized();
    if (!response.ok) throw await errorFrom(response);
    if (response.status === 204) return null as T;
    return (await response.json()) as T;
  }

  return { request };
}

/** "1:30 pm on 1 Dec" in the given time zone, or the browser's own when none is given. */
export function formatLocal(iso: string, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
    day: "numeric",
    month: "numeric",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hours = Number(get("hour"));
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const suffix = hours < 12 ? "am" : "pm";
  return `${hour12}:${get("minute")} ${suffix} on ${Number(get("day"))} ${MONTHS[Number(get("month")) - 1]}`;
}
