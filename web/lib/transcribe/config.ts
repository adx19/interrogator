// The speech model and the limits, in one place. Swapping to the larger model later is
// this one line (and its download size below).
export const WHISPER_MODEL = "Xenova/whisper-tiny.en";
export const WHISPER_DTYPE = "q8"; // the quantized files
export const MODEL_DOWNLOAD_MB = 46; // the model plus the runtime, for the first-use note

export const TARGET_RATE = 16_000; // Whisper takes 16 kHz mono
export const MAX_RECORDING_SECONDS = 180; // one recording; record again to add more
export const MAX_ANSWER_CHARS = 4000; // the API's limit for one answer

/** The ONNX runtime is served from our own domain (copied from the installed package at
 * build time by scripts/copyOrt.mjs), so no request goes to a CDN. The plain build is
 * enough because only WebAssembly is used. */
export const ORT_FILES = [
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
] as const;
export const ORT_PATHS = {
  mjs: "/ort/ort-wasm-simd-threaded.mjs",
  wasm: "/ort/ort-wasm-simd-threaded.wasm",
} as const;
