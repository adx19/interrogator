// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const replace = vi.fn();
let session: object | null = null;

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
    },
  }),
}));

import { AuthGuard } from "../components/AuthGuard";

afterEach(() => {
  cleanup();
  replace.mockReset();
});

test("signed-out users are sent to /signin", async () => {
  session = null;
  render(<AuthGuard>secret page</AuthGuard>);

  await waitFor(() => expect(replace).toHaveBeenCalledWith("/signin"));
  expect(screen.queryByText("secret page")).toBeNull();
});

test("signed-in users see the page", async () => {
  session = { access_token: "t", user: { id: "u" } };
  render(<AuthGuard>secret page</AuthGuard>);

  expect(await screen.findByText("secret page")).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();
});
