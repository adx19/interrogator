import { expect, test } from "vitest";

import {
  TranscribeError,
  type WorkerLike,
  createTranscriber,
} from "../lib/transcribe/client";
import type { FromWorker, ToWorker } from "../lib/transcribe/protocol";

/** A worker the test drives by hand. */
class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  terminated = false;
  private onMessage: ((event: MessageEvent<FromWorker>) => void)[] = [];
  private onError: ((event: Event) => void)[] = [];
  postMessage(message: ToWorker) {
    this.sent.push(message);
  }
  addEventListener(type: string, listener: (event: never) => void) {
    if (type === "message") this.onMessage.push(listener as never);
    else this.onError.push(listener as never);
  }
  terminate() {
    this.terminated = true;
  }
  say(message: FromWorker) {
    for (const listener of this.onMessage)
      listener({ data: message } as MessageEvent<FromWorker>);
  }
  crash() {
    for (const listener of this.onError) listener(new Event("error"));
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const transcriber = createTranscriber(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { transcriber, workers };
}

test("load asks the worker to load, reports progress, and resolves when ready", async () => {
  const { transcriber, workers } = setup();
  const seen: number[] = [];

  const loading = transcriber.load((percent) => seen.push(percent));
  expect(workers).toHaveLength(1);
  expect(workers[0].sent).toEqual([{ type: "load" }]);
  workers[0].say({ type: "progress", percent: 40 });
  workers[0].say({ type: "progress", percent: 100 });
  workers[0].say({ type: "ready" });
  await loading;

  expect(seen).toEqual([40, 100]);
});

test("a second load after ready does nothing more", async () => {
  const { transcriber, workers } = setup();
  const first = transcriber.load();
  workers[0].say({ type: "ready" });
  await first;

  await transcriber.load();

  expect(workers).toHaveLength(1);
  expect(workers[0].sent).toEqual([{ type: "load" }]);
});

test("two loads at once share one download", async () => {
  const { transcriber, workers } = setup();
  const a = transcriber.load();
  const b = transcriber.load();
  workers[0].say({ type: "ready" });
  await Promise.all([a, b]);

  expect(workers[0].sent.filter((m) => m.type === "load")).toHaveLength(1);
});

test("a failed download is a model error, and the next load tries again", async () => {
  const { transcriber, workers } = setup();
  const first = transcriber.load();
  workers[0].say({ type: "error", stage: "load", message: "network" });

  await expect(first).rejects.toMatchObject({ kind: "model" });
  await expect(first).rejects.toBeInstanceOf(TranscribeError);
  expect(workers[0].terminated).toBe(true);

  const second = transcriber.load();
  expect(workers).toHaveLength(2);
  workers[1].say({ type: "ready" });
  await second;
});

test("the worker crashing while loading is a model error", async () => {
  const { transcriber, workers } = setup();
  const loading = transcriber.load();
  workers[0].crash();

  await expect(loading).rejects.toMatchObject({ kind: "model" });
});

test("transcribe sends the audio and returns the worker's text", async () => {
  const { transcriber, workers } = setup();
  const loading = transcriber.load();
  workers[0].say({ type: "ready" });
  await loading;
  const audio = new Float32Array([0.1, 0.2]);

  const result = transcriber.transcribe(audio);
  const sent = workers[0].sent.at(-1);
  expect(sent).toMatchObject({ type: "transcribe", audio });
  workers[0].say({
    type: "result",
    id: (sent as { id: number }).id,
    text: "hello there",
  });

  await expect(result).resolves.toBe("hello there");
});

test("two transcriptions in flight are told apart by id", async () => {
  const { transcriber, workers } = setup();
  const loading = transcriber.load();
  workers[0].say({ type: "ready" });
  await loading;

  const one = transcriber.transcribe(new Float32Array(1));
  const two = transcriber.transcribe(new Float32Array(2));
  const [a, b] = workers[0].sent.slice(-2) as { id: number }[];
  workers[0].say({ type: "result", id: b.id, text: "second" });
  workers[0].say({ type: "result", id: a.id, text: "first" });

  await expect(one).resolves.toBe("first");
  await expect(two).resolves.toBe("second");
});

test("a transcription error is a failed error for that request only", async () => {
  const { transcriber, workers } = setup();
  const loading = transcriber.load();
  workers[0].say({ type: "ready" });
  await loading;

  const bad = transcriber.transcribe(new Float32Array(1));
  const id = (workers[0].sent.at(-1) as { id: number }).id;
  workers[0].say({ type: "error", stage: "transcribe", id, message: "oops" });

  await expect(bad).rejects.toMatchObject({ kind: "failed" });
});

test("dispose ends the worker, and a later load starts a new one", async () => {
  const { transcriber, workers } = setup();
  const loading = transcriber.load();
  workers[0].say({ type: "ready" });
  await loading;

  transcriber.dispose();
  expect(workers[0].terminated).toBe(true);

  void transcriber.load();
  expect(workers).toHaveLength(2);
});

// Each recording calls load() with its own progress callback. Once the model is ready
// they are dropped, so a page that answers many questions by voice keeps none of them.
test("progress callbacks are not kept once the model is ready", async () => {
  const { transcriber, workers } = setup();
  const first: number[] = [];
  const later: number[] = [];
  const loading = transcriber.load((percent) => first.push(percent));
  workers[0].say({ type: "progress", percent: 40 });
  workers[0].say({ type: "ready" });
  await loading;

  await transcriber.load((percent) => later.push(percent));
  workers[0].say({ type: "progress", percent: 99 });

  expect(first).toEqual([40]);
  expect(later).toEqual([]);
});
