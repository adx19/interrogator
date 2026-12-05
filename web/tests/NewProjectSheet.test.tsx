// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

const request = vi.fn();
const upload = vi.fn();

vi.mock("../lib/api", () => ({
  api: { request: (...args: unknown[]) => request(...args) },
}));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: "user-1" } } },
      }),
    },
    storage: {
      from: () => ({ upload: (...args: unknown[]) => upload(...args) }),
    },
  }),
}));

import { NewProjectSheet } from "../components/NewProjectSheet";

beforeAll(() => {
  // jsdom has <dialog> but not showModal; open it the simple way.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  request.mockReset();
  upload.mockReset();
});
afterEach(cleanup);

function renderSheet(onCreated = vi.fn()) {
  render(
    <NewProjectSheet open onClose={() => undefined} onCreated={onCreated} />,
  );
  return onCreated;
}

const uploadButton = () => screen.getByRole("button", { name: "Upload" });
const consent = () =>
  screen.getByRole("checkbox", { name: "I understand and accept" });

test("Upload stays disabled until the consent box is ticked", () => {
  renderSheet();
  fireEvent.change(screen.getByLabelText("Repository URL"), {
    target: { value: "https://github.com/octo/hello" },
  });
  fireEvent.change(screen.getByLabelText("Project name"), {
    target: { value: "hello" },
  });

  expect((uploadButton() as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(consent());
  expect((uploadButton() as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(consent());
  expect((uploadButton() as HTMLButtonElement).disabled).toBe(true);
});

test("the consent notice lists the four points", () => {
  renderSheet();

  expect(
    screen.getByRole("heading", { name: "Before you upload" }),
  ).toBeTruthy();
  for (const point of [
    "Parts of your code are sent to Google's Gemini API to write and score questions.",
    "Files like .env are skipped and likely keys and tokens are removed before anything is sent.",
    "Your code is kept until you delete the project.",
    "Only upload code you are allowed to share.",
  ]) {
    expect(screen.getByText(point)).toBeTruthy();
  }
});

test("a GitHub project is created after consent", async () => {
  request.mockResolvedValue({ id: "p1" });
  const onCreated = renderSheet();
  fireEvent.change(screen.getByLabelText("Repository URL"), {
    target: { value: "https://github.com/octo/hello" },
  });
  fireEvent.change(screen.getByLabelText("Project name"), {
    target: { value: "hello" },
  });
  fireEvent.click(consent());
  fireEvent.click(uploadButton());

  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "p1" }));
  expect(request).toHaveBeenCalledWith("/projects", {
    method: "POST",
    body: { name: "hello", source_url: "https://github.com/octo/hello" },
  });
});

function chooseZip(file: File) {
  fireEvent.click(screen.getByRole("radio", { name: "Zip upload" }));
  fireEvent.change(screen.getByLabelText("Click or drop a .zip file"), {
    target: { files: [file] },
  });
}

function sized(name: string, type: string, size: number): File {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

test("a zip over 50 MB is refused in the browser", () => {
  renderSheet();
  chooseZip(sized("big.zip", "application/zip", 50 * 1024 * 1024 + 1));

  expect(screen.getByText("This file is larger than 50 MB.")).toBeTruthy();
});

test("a file that is not a zip is refused in the browser", () => {
  renderSheet();
  chooseZip(sized("code.tar.gz", "application/gzip", 100));

  expect(screen.getByText("Choose a .zip file.")).toBeTruthy();
});

test("a zip is uploaded to the user's folder, then recorded", async () => {
  upload.mockResolvedValue({ data: { path: "x" }, error: null });
  request.mockResolvedValue({ id: "p2" });
  const onCreated = renderSheet();
  chooseZip(sized("shop.zip", "application/zip", 1000));
  fireEvent.click(consent());
  fireEvent.click(uploadButton());

  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: "p2" }));
  const [path] = upload.mock.calls[0] as [string];
  expect(path).toMatch(/^user-1\/[0-9a-f-]{36}\.zip$/);
  expect(request).toHaveBeenCalledWith("/projects", {
    method: "POST",
    body: { name: "shop", storage_path: path },
  });
});

test("API errors are shown with their message", async () => {
  const { ApiError } = await import("../lib/apiClient");
  request.mockRejectedValue(
    new ApiError(
      409,
      "project_limit",
      "You can keep up to 5 projects. Delete one to add another.",
    ),
  );
  renderSheet();
  fireEvent.change(screen.getByLabelText("Repository URL"), {
    target: { value: "https://github.com/octo/hello" },
  });
  fireEvent.click(consent());
  fireEvent.click(uploadButton());

  expect(
    await screen.findByText(
      "You can keep up to 5 projects. Delete one to add another.",
    ),
  ).toBeTruthy();
});
