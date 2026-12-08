// The speech worker: Whisper through Transformers.js, on WebAssembly, off the page's
// thread. The model comes from Hugging Face once and is kept in the browser's cache; the
// audio never leaves the browser.
import { env, pipeline } from "@huggingface/transformers";

import type { FromWorker, ToWorker } from "./protocol";
import { ORT_PATHS, WHISPER_DTYPE, WHISPER_MODEL } from "./config";
import { type LoadRecognizer, createHandler } from "./whisperHandler";

env.backends.onnx.wasm!.wasmPaths = { ...ORT_PATHS }; // our own domain, not a CDN
env.allowLocalModels = false; // only the hub; no local model folder to probe

const load: LoadRecognizer = async (progress_callback) => {
  const recognizer = await pipeline(
    "automatic-speech-recognition",
    WHISPER_MODEL,
    {
      device: "wasm",
      dtype: WHISPER_DTYPE,
      progress_callback,
    },
  );
  return async (audio) =>
    (await recognizer(audio, { chunk_length_s: 30 })) as { text: string };
};

const handle = createHandler(load, (message: FromWorker) =>
  self.postMessage(message),
);
self.addEventListener("message", (event: MessageEvent<ToWorker>) => {
  void handle(event.data);
});
