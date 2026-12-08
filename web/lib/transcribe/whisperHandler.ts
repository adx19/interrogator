import type { FromWorker, ToWorker } from "./protocol";

export type ProgressEvent = {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
};
export type Recognizer = (audio: Float32Array) => Promise<{ text: string }>;
export type LoadRecognizer = (
  onProgress: (event: ProgressEvent) => void,
) => Promise<Recognizer>;

const reason = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught);

/** The worker's logic, apart from the worker itself so it can be tested: loads the model
 * once, reports one download percentage, and answers each transcribe request by id. */
export function createHandler(
  load: LoadRecognizer,
  post: (message: FromWorker) => void,
) {
  let recognizer: Recognizer | null = null;
  let loading: Promise<Recognizer> | null = null;
  const files = new Map<string, { loaded: number; total: number }>();
  let shown = 0;

  function onProgress(event: ProgressEvent) {
    if (event.status !== "progress" || !event.file || !event.total) return;
    files.set(event.file, {
      loaded: Math.min(event.loaded ?? 0, event.total),
      total: event.total,
    });
    let loaded = 0;
    let total = 0;
    for (const file of files.values()) {
      loaded += file.loaded;
      total += file.total;
    }
    shown = Math.max(shown, Math.min(100, Math.round((loaded / total) * 100)));
    post({ type: "progress", percent: shown });
  }

  return async (message: ToWorker) => {
    if (message.type === "load") {
      try {
        loading ??= load(onProgress);
        recognizer = await loading;
        post({ type: "ready" });
      } catch (caught) {
        loading = null;
        post({ type: "error", stage: "load", message: reason(caught) });
      }
      return;
    }
    try {
      if (!recognizer) throw new Error("The speech model is not loaded.");
      const { text } = await recognizer(message.audio);
      post({ type: "result", id: message.id, text: text.trim() });
    } catch (caught) {
      post({
        type: "error",
        stage: "transcribe",
        id: message.id,
        message: reason(caught),
      });
    }
  };
}
