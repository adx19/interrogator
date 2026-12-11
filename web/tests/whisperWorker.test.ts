import { expect, test, vi } from "vitest";

import type { FromWorker, ToWorker } from "../lib/transcribe/protocol";

// The worker file itself, with the library and the worker's global faked: it must load
// the chosen model, quantized, on WebAssembly only, and serve the runtime from this site.
const library = vi.hoisted(() => ({
  pipeline: vi.fn(async () => async () => ({ text: " spoken " })),
  env: { allowLocalModels: true, backends: { onnx: { wasm: {} } } },
}));
vi.mock("@huggingface/transformers", () => library);

const posted: FromWorker[] = [];
const listeners: ((event: MessageEvent<ToWorker>) => void)[] = [];
vi.stubGlobal("self", {
  postMessage: (message: FromWorker) => posted.push(message),
  addEventListener: (_: string, listener: (event: MessageEvent) => void) =>
    listeners.push(listener),
});

async function send(message: ToWorker) {
  for (const listener of listeners)
    listener({ data: message } as MessageEvent<ToWorker>);
  await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0));
}

test("the worker loads whisper-base.en, q8, on WebAssembly, with the runtime from this site", async () => {
  await import("../lib/transcribe/whisper.worker");

  await send({ type: "load" });

  expect(posted.at(-1)).toEqual({ type: "ready" });
  expect(library.pipeline).toHaveBeenCalledTimes(1);
  expect(library.pipeline).toHaveBeenCalledWith(
    "automatic-speech-recognition",
    "Xenova/whisper-base.en",
    expect.objectContaining({ device: "wasm", dtype: "q8" }),
  );
  expect(library.env.allowLocalModels).toBe(false);
  expect(library.env.backends.onnx.wasm).toEqual({
    wasmPaths: {
      mjs: "/ort/ort-wasm-simd-threaded.mjs",
      wasm: "/ort/ort-wasm-simd-threaded.wasm",
    },
  });
});
