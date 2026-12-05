// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
    },
  }),
}));

import { SignInPage } from "../components/SignInPage";

afterEach(cleanup);

test("the sign-in sentence names only the data notice, which links to /privacy", () => {
  render(<SignInPage />);

  const sentence = screen.getByText(/By continuing you accept/);
  expect(sentence.textContent).toBe(
    "By continuing you accept the data notice.",
  );
  expect(sentence.textContent).not.toMatch(/terms/i);
  expect(
    screen.getByRole("link", { name: "data notice" }).getAttribute("href"),
  ).toBe("/privacy");
});
