import type { FromWorker, ToWorker } from "./protocol";

/** "model": the speech model could not be downloaded or started. "failed": one recording
 * could not be turned into text. */
export class TranscribeError extends Error {
  constructor(
    public kind: "model" | "failed",
    message: string,
  ) {
    super(message);
  }
}

/** The part of a Worker the client uses, so tests can drive a fake one. */
export type WorkerLike = {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<FromWorker>) => void,
  ): void;
  addEventListener(type: "error", listener: (event: Event) => void): void;
  terminate(): void;
};

export type Transcriber = {
  load(onProgress?: (percent: number) => void): Promise<void>;
  transcribe(audio: Float32Array): Promise<string>;
  dispose(): void;
};

type Pending = {
  resolve: (text: string) => void;
  reject: (error: TranscribeError) => void;
};

/** Talks to the speech worker: one download shared by every caller, and one request per
 * recording matched to its answer by id. The worker is created on first use. */
export function createTranscriber(makeWorker: () => WorkerLike): Transcriber {
  let worker: WorkerLike | null = null;
  let loading: Promise<void> | null = null;
  let ready = false;
  let nextId = 1;
  let progressListeners: ((percent: number) => void)[] = [];
  const pending = new Map<number, Pending>();
  let failLoad: ((error: TranscribeError) => void) | null = null;
  let finishLoad: (() => void) | null = null;

  function reset() {
    worker?.terminate();
    worker = null;
    loading = null;
    ready = false;
    progressListeners = [];
    for (const request of pending.values())
      request.reject(
        new TranscribeError("failed", "The speech worker stopped."),
      );
    pending.clear();
  }

  function start(): WorkerLike {
    const created = makeWorker();
    created.addEventListener("message", (event) => {
      const message = event.data;
      if (message.type === "progress") {
        for (const listener of progressListeners) listener(message.percent);
      } else if (message.type === "ready") {
        ready = true;
        progressListeners = []; // the download is over; keep no caller's callback
        finishLoad?.();
      } else if (message.type === "result") {
        pending.get(message.id)?.resolve(message.text);
        pending.delete(message.id);
      } else if (message.stage === "load") {
        const reject = failLoad;
        reset();
        reject?.(new TranscribeError("model", message.message));
      } else if (message.id !== undefined) {
        pending
          .get(message.id)
          ?.reject(new TranscribeError("failed", message.message));
        pending.delete(message.id);
      }
    });
    created.addEventListener("error", () => {
      const reject = failLoad;
      const wasReady = ready;
      reset();
      if (!wasReady)
        reject?.(new TranscribeError("model", "The speech worker failed."));
    });
    return created;
  }

  return {
    load(onProgress) {
      if (ready) return Promise.resolve();
      if (onProgress) progressListeners.push(onProgress);
      if (loading) return loading;
      worker = start();
      loading = new Promise<void>((resolve, reject) => {
        finishLoad = resolve;
        failLoad = reject;
      });
      worker.postMessage({ type: "load" });
      return loading;
    },

    transcribe(audio) {
      const target = worker;
      if (!target || !ready)
        return Promise.reject(
          new TranscribeError("failed", "The speech model is not loaded."),
        );
      const id = nextId++;
      return new Promise<string>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        target.postMessage({ type: "transcribe", id, audio }, [audio.buffer]);
      });
    },

    dispose: reset,
  };
}
