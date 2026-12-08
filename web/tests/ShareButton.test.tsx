// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ApiError } from "../lib/apiClient";

const request = vi.fn();
vi.mock("../lib/api", () => ({
  api: { request: (...a: unknown[]) => request(...a) },
}));

import { ShareButton } from "../components/ShareButton";

const TOKEN = "T".repeat(43);

beforeEach(() => {
  request.mockReset();
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
});
afterEach(cleanup);

test("not shared yet: a Share button, then the link once it is made", async () => {
  request.mockImplementation(
    async (path: string, options?: { method?: string }) => {
      if (path === "/sessions/s1/share" && !options?.method)
        return { active: false };
      if (options?.method === "POST") return { token: TOKEN };
    },
  );
  render(<ShareButton sessionId="s1" />);

  fireEvent.click(await screen.findByRole("button", { name: "Share" }));

  const link = (await screen.findByLabelText("Share link")) as HTMLInputElement;
  expect(link.value).toBe(`${window.location.origin}/r#${TOKEN}`);
  expect(link.readOnly).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(link.value);
});

test("a link that already exists is never shown again, only turned off", async () => {
  request.mockImplementation(
    async (path: string, options?: { method?: string }) => {
      if (!options?.method) return { active: true };
      if (options.method === "DELETE") return null;
    },
  );
  render(<ShareButton sessionId="s1" />);

  await screen.findByText(/can't be shown again/);
  expect(screen.queryByLabelText("Share link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));

  await screen.findByRole("button", { name: "Share" });
  expect(request).toHaveBeenCalledWith("/sessions/s1/share", {
    method: "DELETE",
  });
});

test("turning the link off removes the link from the page", async () => {
  request.mockImplementation(
    async (_path: string, options?: { method?: string }) => {
      if (!options?.method) return { active: false };
      if (options.method === "POST") return { token: TOKEN };
      return null;
    },
  );
  render(<ShareButton sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Share" }));
  await screen.findByLabelText("Share link");

  fireEvent.click(screen.getByRole("button", { name: "Turn off link" }));

  await waitFor(() => expect(screen.queryByLabelText("Share link")).toBeNull());
  screen.getByRole("button", { name: "Share" });
});

test("an error is said plainly and the button stays", async () => {
  request.mockImplementation(
    async (_path: string, options?: { method?: string }) => {
      if (!options?.method) return { active: false };
      throw new ApiError(
        409,
        "not_finished",
        "Only a finished interview can be shared.",
      );
    },
  );
  render(<ShareButton sessionId="s1" />);

  fireEvent.click(await screen.findByRole("button", { name: "Share" }));

  await screen.findByText("Only a finished interview can be shared.");
  screen.getByRole("button", { name: "Share" });
});

test("when copying is refused it says so and the link stays selectable", async () => {
  Object.assign(navigator, {
    clipboard: {
      writeText: vi.fn(async () => {
        throw new Error("denied");
      }),
    },
  });
  request.mockImplementation(
    async (_path: string, options?: { method?: string }) => {
      if (!options?.method) return { active: false };
      return { token: TOKEN };
    },
  );
  render(<ShareButton sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: "Share" }));
  await screen.findByLabelText("Share link");

  fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

  await screen.findByText(/Couldn't copy/);
  screen.getByLabelText("Share link");
});

test("the dialog says what a shared report includes", async () => {
  request.mockResolvedValue({ active: false });
  render(<ShareButton sessionId="s1" />);

  await screen.findByRole("button", { name: "Share" });

  screen.getByText(
    "Shared reports include your questions and answers, which may mention file and function names from your code. The code itself is never shared.",
  );
});
