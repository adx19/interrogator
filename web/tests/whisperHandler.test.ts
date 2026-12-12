import { expect, test } from "vitest";

import type { FromWorker } from "../lib/transcribe/protocol";
import {
  type LoadRecognizer,
  createHandler,
} from "../lib/transcribe/whisperHandler";

function setup(load: LoadRecognizer) {
  const out: FromWorker[] = [];
  const handle = createHandler(load, (message) => out.push(message));
  return { out, handle };
}

const ok: LoadRecognizer = async () => async () => ({ text: " hello " });

test("load reports ready", async () => {
  const { out, handle } = setup(ok);

  await handle({ type: "load" });

  expect(out.at(-1)).toEqual({ type: "ready" });
});

// The library sends a "progress_total" before each per-file "progress", counting every
// file the model needs from the start (sizes asked for up front).
test("download progress is the library's one percentage across all the files", async () => {
  const { out, handle } = setup(async (onProgress) => {
    onProgress({ status: "initiate", file: "a.onnx" });
    onProgress({ status: "progress_total", loaded: 10, total: 200 });
    onProgress({ status: "progress", file: "a.onnx", loaded: 10, total: 100 });
    onProgress({ status: "progress_total", loaded: 60, total: 200 });
    onProgress({ status: "progress", file: "b.onnx", loaded: 50, total: 100 });
    onProgress({ status: "progress_total", loaded: 150, total: 200 });
    onProgress({ status: "progress", file: "a.onnx", loaded: 100, total: 100 });
    onProgress({ status: "done", file: "a.onnx" });
    return async () => ({ text: "" });
  });

  await handle({ type: "load" });

  const percents = out.flatMap((m) =>
    m.type === "progress" ? [m.percent] : [],
  );
  expect(percents).toEqual([5, 30, 75]);
});

// Seen with the real base.en download (11 Dec): config.json (2 KB) finished first, and
// counting only the files seen so far showed 100% for the whole 79 MB download.
test("a small file finishing first does not show the download as done", async () => {
  const total = 79_041_253;
  const { out, handle } = setup(async (onProgress) => {
    onProgress({ status: "progress_total", loaded: 2202, total });
    onProgress({
      status: "progress",
      file: "config.json",
      loaded: 2202,
      total: 2202,
    });
    onProgress({ status: "progress_total", loaded: total / 2, total });
    onProgress({
      status: "progress",
      file: "onnx/decoder_model_merged_quantized.onnx",
      loaded: 39_000_000,
      total: 53_700_000,
    });
    return async () => ({ text: "" });
  });

  await handle({ type: "load" });

  const percents = out.flatMap((m) =>
    m.type === "progress" ? [m.percent] : [],
  );
  expect(percents).toEqual([0, 50]);
});

test("progress never goes above 100 or backwards", async () => {
  const { out, handle } = setup(async (onProgress) => {
    onProgress({ status: "progress_total", loaded: 80, total: 100 });
    onProgress({ status: "progress_total", loaded: 70, total: 100 });
    onProgress({ status: "progress_total", loaded: 150, total: 100 });
    return async () => ({ text: "" });
  });

  await handle({ type: "load" });

  const percents = out.flatMap((m) =>
    m.type === "progress" ? [m.percent] : [],
  );
  expect(percents).toEqual([80, 80, 100]);
});

test("events that are not downloads are ignored", async () => {
  const { out, handle } = setup(async (onProgress) => {
    onProgress({ status: "ready" });
    onProgress({ status: "download", file: "a" });
    onProgress({ status: "progress_total", loaded: 0, total: 0 });
    return async () => ({ text: "" });
  });

  await handle({ type: "load" });

  expect(out.filter((m) => m.type === "progress")).toEqual([]);
});

test("a failed load is an error for the load stage", async () => {
  const { out, handle } = setup(async () => {
    throw new Error("network down");
  });

  await handle({ type: "load" });

  expect(out.at(-1)).toEqual({
    type: "error",
    stage: "load",
    message: "network down",
  });
});

test("transcribe returns the trimmed text for that request id", async () => {
  const { out, handle } = setup(ok);
  await handle({ type: "load" });

  await handle({ type: "transcribe", id: 7, audio: new Float32Array(10) });

  expect(out.at(-1)).toEqual({ type: "result", id: 7, text: "hello" });
});

test("a failing transcription is an error for that id", async () => {
  const { out, handle } = setup(async () => async () => {
    throw new Error("out of memory");
  });
  await handle({ type: "load" });

  await handle({ type: "transcribe", id: 3, audio: new Float32Array(10) });

  expect(out.at(-1)).toEqual({
    type: "error",
    stage: "transcribe",
    id: 3,
    message: "out of memory",
  });
});

test("transcribe before load is an error, not a crash", async () => {
  const { out, handle } = setup(ok);

  await handle({ type: "transcribe", id: 1, audio: new Float32Array(1) });

  expect(out.at(-1)).toMatchObject({
    type: "error",
    stage: "transcribe",
    id: 1,
  });
});

test("loading twice loads the model once", async () => {
  let loads = 0;
  const { out, handle } = setup(async () => {
    loads += 1;
    return async () => ({ text: "x" });
  });

  await handle({ type: "load" });
  await handle({ type: "load" });

  expect(loads).toBe(1);
  expect(out.filter((m) => m.type === "ready")).toHaveLength(2);
});
