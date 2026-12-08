import fc from "fast-check";
import { expect, test } from "vitest";

import {
  mixToMono,
  resampleLinear,
  rms,
  toWhisperInput,
} from "../lib/transcribe/audio";

const f32 = (...values: number[]) => Float32Array.from(values);

test("mono input is left as it is", () => {
  expect(Array.from(mixToMono([f32(0.5, -0.5, 0.25)]))).toEqual([
    0.5, -0.5, 0.25,
  ]);
});

test("stereo is averaged into one channel", () => {
  const mono = mixToMono([f32(1, 0, 0.5), f32(0, 1, 0.5)]);
  expect(Array.from(mono)).toEqual([0.5, 0.5, 0.5]);
});

test("no channels gives no samples", () => {
  expect(mixToMono([]).length).toBe(0);
});

test("the same rate returns the same samples", () => {
  const input = f32(0.1, 0.2, 0.3);
  expect(Array.from(resampleLinear(input, 16000, 16000))).toEqual(
    Array.from(input),
  );
});

test("48 kHz down to 16 kHz keeps a third of the samples", () => {
  const input = Float32Array.from({ length: 4800 }, (_, i) => i);
  const out = resampleLinear(input, 48000, 16000);
  expect(out.length).toBe(1600);
  expect(out[0]).toBe(0);
  expect(out[1]).toBeCloseTo(3, 5); // every third sample of a ramp
});

test("44.1 kHz to 16 kHz gives the right length", () => {
  const out = resampleLinear(new Float32Array(44100), 44100, 16000);
  expect(out.length).toBe(16000);
});

test("8 kHz up to 16 kHz interpolates between samples", () => {
  const out = resampleLinear(f32(0, 1), 8000, 16000);
  expect(out.length).toBe(4);
  expect(out[0]).toBe(0);
  expect(out[1]).toBeCloseTo(0.5, 5);
});

test("an empty recording stays empty", () => {
  expect(resampleLinear(new Float32Array(0), 48000, 16000).length).toBe(0);
});

test("any recording becomes 16 kHz mono and stays within the original range", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(8000, 11025, 22050, 44100, 48000),
      fc.array(fc.float({ min: -1, max: 1, noNaN: true }), {
        minLength: 1,
        maxLength: 400,
      }),
      (rate, values) => {
        const out = toWhisperInput([Float32Array.from(values)], rate);
        expect(out.length).toBe(Math.floor((values.length * 16000) / rate));
        const lo = Math.min(...values) - 1e-6;
        const hi = Math.max(...values) + 1e-6;
        for (const v of out) expect(v >= lo && v <= hi).toBe(true);
      },
    ),
  );
});

test("rms of silence is 0 and of a full-scale square wave is 1", () => {
  expect(rms(new Float32Array(100))).toBe(0);
  expect(rms(f32(1, -1, 1, -1))).toBeCloseTo(1, 6);
  expect(rms(new Float32Array(0))).toBe(0);
});
