// The speech model and the limits, in one place. Swapping to the larger model later is
// this one line (and its download size below).
export const WHISPER_MODEL = "Xenova/whisper-tiny.en";
export const WHISPER_DTYPE = "q8"; // the quantized files
export const MODEL_DOWNLOAD_MB = 46; // the model plus the runtime, for the first-use note

export const TARGET_RATE = 16_000; // Whisper takes 16 kHz mono
export const MAX_RECORDING_SECONDS = 180; // one recording; record again to add more
export const MAX_ANSWER_CHARS = 4000; // the API's limit for one answer
