import { rms } from "./audio";

// Below this a recording is room noise, not speech (speech is around 0.02 and louder).
export const SILENCE_RMS = 0.004;

export function isSilent(samples: Float32Array): boolean {
  return rms(samples) < SILENCE_RMS;
}

// What Whisper writes when nobody spoke, as a whole transcript.
const FILLER = /^(you|thank you|thanks|thanks for watching|bye)\W*$/i;

/** The transcript to use, or null when it holds no speech: empty, only sound tags like
 * [BLANK_AUDIO] or (silence), or a lone "you" or "thank you" that Whisper makes up. */
export function cleanTranscript(text: string): string | null {
  const spoken = text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(spoken)) return null;
  if (FILLER.test(spoken)) return null;
  return spoken;
}

/** Adds a transcript after what is already in the answer box, cut to the API's limit. */
export function appendTranscript(
  previous: string,
  addition: string,
  max: number,
): { text: string; truncated: boolean } {
  const gap = previous === "" || /\s$/.test(previous) ? "" : " ";
  const joined = previous + gap + addition;
  return joined.length <= max
    ? { text: joined, truncated: false }
    : { text: joined.slice(0, max), truncated: true };
}
