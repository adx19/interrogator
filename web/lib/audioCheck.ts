// The logic of the audio checks on the Start briefing, apart from the screen.
import { SILENCE_RMS } from "./transcribe/text";

export const LISTEN_SENTENCE =
  "This is a test of the interviewer's voice. If you can hear it clearly, choose I heard it.";
// Technical words on purpose: the same kind of talk the real answers will have.
export const MIC_SENTENCE =
  "Postgres uses a unique index to stop two requests creating the same code.";
export const MIC_CHECK_SECONDS = 8;

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** The share of the expected words found in what was heard, 0 to 100. Order, case and
 * punctuation do not matter; a word counts once for each time it was expected. */
export function matchScore(expected: string, heard: string): number {
  const wanted = words(expected);
  if (wanted.length === 0) return 0;
  const available = new Map<string, number>();
  for (const word of words(heard))
    available.set(word, (available.get(word) ?? 0) + 1);
  let found = 0;
  for (const word of wanted) {
    const left = available.get(word) ?? 0;
    if (left > 0) {
      found += 1;
      available.set(word, left - 1);
    }
  }
  return Math.round((found / wanted.length) * 100);
}

export type Band = "good" | "fair" | "poor";

export function bandFor(percent: number): Band {
  if (percent >= 80) return "good";
  if (percent >= 50) return "fair";
  return "poor";
}

export const ADVICE: Record<Band, string> = {
  good: "Your microphone works well for spoken answers.",
  fair: "Mostly right. Move closer, cut background noise and speak at a steady pace.",
  poor: "Too much was missed. Try another microphone or move closer, or type your answers.",
};

/** Headset microphones that run over Bluetooth drop to call quality, and transcribe badly. */
export function isBluetoothLabel(label: string): boolean {
  return /hands-?free|headset|bluetooth|airpods/i.test(label);
}

/** A 0 to 100 reading for the level meter. A square root, because loudness is felt on a
 * curve: ordinary speech then fills a good part of the bar. */
export function levelPercent(rms: number): number {
  if (!(rms > 0)) return 0;
  return Math.min(100, Math.round(Math.sqrt(rms / 0.15) * 100));
}

/** About two seconds of readings (one every 100 ms). */
export const QUIET_READINGS = 20;

/** True when the latest readings have all stayed under the silence threshold. */
export function tooQuiet(levels: number[]): boolean {
  if (levels.length < QUIET_READINGS) return false;
  return levels.slice(-QUIET_READINGS).every((level) => level < SILENCE_RMS);
}
