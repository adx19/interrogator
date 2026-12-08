import { TARGET_RATE } from "./config";

/** One channel from any number: the average of them. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const length = Math.min(...channels.map((channel) => channel.length));
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (const channel of channels) sum += channel[i];
    mono[i] = sum / channels.length;
  }
  return mono;
}

/** Linear interpolation from one sample rate to another. The browser's own decoder
 * already resamples to 16 kHz; this is the safety net for a browser that does not. */
export function resampleLinear(
  input: Float32Array,
  from: number,
  to: number,
): Float32Array {
  if (from === to) return input;
  const length = Math.floor((input.length * to) / from);
  const out = new Float32Array(length);
  const last = input.length - 1;
  for (let i = 0; i < length; i++) {
    const position = (i * from) / to;
    const index = Math.floor(position);
    const next = Math.min(index + 1, last);
    const fraction = position - index;
    out[i] = input[index] * (1 - fraction) + input[next] * fraction;
  }
  return out;
}

/** Whisper's input: 16 kHz, one channel. */
export function toWhisperInput(
  channels: Float32Array[],
  rate: number,
): Float32Array {
  return resampleLinear(mixToMono(channels), rate, TARGET_RATE);
}

/** Root mean square: how loud a recording is, 0 for silence. */
export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}
