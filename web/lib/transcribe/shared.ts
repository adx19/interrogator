import { type Transcriber, type WorkerLike, createTranscriber } from "./client";

let instance: Transcriber | null = null;

/** The one speech worker for the page, made on first use and kept, so the model is
 * loaded once however many questions are answered by voice. */
export function getTranscriber(): Transcriber {
  instance ??= createTranscriber(
    () =>
      new Worker(new URL("./whisper.worker.ts", import.meta.url), {
        type: "module",
      }) as unknown as WorkerLike,
  );
  return instance;
}
