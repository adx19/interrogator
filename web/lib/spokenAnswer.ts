import { useCallback, useEffect, useRef, useState } from "react";

import { audioConstraints } from "./micChoice";
import { stopSpeech } from "./readAloud";
import { toWhisperInput } from "./transcribe/audio";
import type { Transcriber } from "./transcribe/client";
import { MAX_RECORDING_SECONDS, TARGET_RATE } from "./transcribe/config";
import { applyGlossary } from "./transcribe/glossary";
import { getTranscriber } from "./transcribe/shared";
import { cleanTranscript, isSilent } from "./transcribe/text";

export type RecorderLike = {
  mimeType: string;
  start(): void;
  stop(): void;
  ondataavailable: ((event: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
};

/** Everything the browser provides, so tests can supply fakes. */
export type Deps = {
  supported: boolean;
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  createRecorder(stream: MediaStream): RecorderLike;
  decode(blob: Blob): Promise<{ channels: Float32Array[]; rate: number }>;
  transcriber: Transcriber;
  stopSpeech(): void;
};

export type SpokenStatus = "idle" | "recording" | "loading" | "transcribing";

export const MESSAGES = {
  denied:
    "Microphone access is blocked. Allow it in your browser's site settings, or type your answer.",
  none: "No microphone was found. Connect one, or type your answer.",
  micFailed:
    "The microphone could not be started. Check that no other app is using it, or type your answer.",
  unsupported:
    "This browser can't record audio here. You can still type your answer.",
  model:
    "The speech model could not be downloaded. Check your connection and try again, or type your answer.",
  failed:
    "That recording could not be turned into text. Try again, or type your answer.",
  noSpeech:
    "No speech was heard. Try again, closer to the microphone, or type your answer.",
};

export function micMessage(caught: unknown): string {
  const name = caught instanceof DOMException ? caught.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return MESSAGES.denied;
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return MESSAGES.none;
  return MESSAGES.micFailed;
}

type AudioContextClass = typeof AudioContext;

function audioContextClass(): AudioContextClass | undefined {
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextClass })
      .webkitAudioContext
  );
}

function browserSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof MediaRecorder !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    audioContextClass() !== undefined
  );
}

function browserDeps(): Deps {
  return {
    supported: browserSupported(),
    getUserMedia: (constraints) =>
      navigator.mediaDevices.getUserMedia(constraints),
    createRecorder: (stream) => new MediaRecorder(stream) as RecorderLike,
    decode: async (blob) => {
      const Context = audioContextClass() as AudioContextClass;
      const context = new Context({ sampleRate: TARGET_RATE }); // the browser resamples while decoding
      try {
        const buffer = await context.decodeAudioData(await blob.arrayBuffer());
        return {
          channels: Array.from({ length: buffer.numberOfChannels }, (_, i) =>
            buffer.getChannelData(i),
          ),
          rate: buffer.sampleRate,
        };
      } finally {
        void context.close();
      }
    },
    transcriber: getTranscriber(),
    stopSpeech,
  };
}

/** Record an answer by voice and turn it into text on this device. Nothing is sent
 * anywhere: the audio is decoded and transcribed in the page and its worker. */
export function useSpokenAnswer(
  onText: (text: string) => void,
  overrides?: Partial<Deps>,
  options: { maxSeconds?: number } = {},
) {
  const maxSeconds = options.maxSeconds ?? MAX_RECORDING_SECONDS;
  const [status, setStatus] = useState<SpokenStatus>("idle");
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = overrides?.supported ?? browserSupported();

  const latest = useRef({ onText, overrides });
  const gone = useRef(false);
  const starting = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<RecorderLike | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    latest.current = { onText, overrides };
  });

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  const release = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };

  function startTimer(onTick?: (elapsed: number) => void) {
    stopTimer();
    const began = Date.now();
    setSeconds(0);
    timer.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - began) / 1000);
      setSeconds(elapsed);
      onTick?.(elapsed);
    }, 250);
  }

  function end(message: string | null) {
    stopTimer();
    if (gone.current) return;
    setError(message);
    setStatus("idle");
    setProgress(null);
  }

  async function finish(deps: Deps, chunks: Blob[], model: Promise<void>) {
    release();
    stopTimer();
    if (gone.current) return;
    setStatus("loading");
    let samples: Float32Array;
    try {
      const blob = new Blob(chunks, { type: recorder.current?.mimeType });
      const { channels, rate } = await deps.decode(blob);
      samples = toWhisperInput(channels, rate);
    } catch {
      return end(MESSAGES.failed);
    }
    if (isSilent(samples)) return end(MESSAGES.noSpeech);
    try {
      await model;
    } catch {
      return end(MESSAGES.model);
    }
    if (gone.current) return;
    setStatus("transcribing");
    startTimer();
    let raw: string;
    try {
      raw = await deps.transcriber.transcribe(samples);
    } catch {
      return end(MESSAGES.failed);
    }
    if (gone.current) return;
    const text = cleanTranscript(raw);
    if (text === null) return end(MESSAGES.noSpeech);
    latest.current.onText(applyGlossary(text));
    end(null);
  }

  async function start() {
    setError(null);
    if (!supported) return setError(MESSAGES.unsupported);
    const deps = { ...browserDeps(), ...latest.current.overrides };
    deps.stopSpeech(); // never talk over the person recording
    starting.current = true;
    let media: MediaStream;
    try {
      media = await deps.getUserMedia(audioConstraints());
    } catch (caught) {
      starting.current = false;
      return setError(micMessage(caught));
    }
    starting.current = false;
    if (gone.current) return media.getTracks().forEach((track) => track.stop());
    stream.current = media;
    const chunks: Blob[] = [];
    const active = deps.createRecorder(media);
    recorder.current = active;
    active.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    // Start fetching the model now, so the download overlaps with speaking.
    const model = deps.transcriber.load(setProgress);
    model.catch(() => undefined); // reported when the recording ends
    active.onstop = () => void finish(deps, chunks, model);
    active.start();
    setStatus("recording");
    startTimer((elapsed) => {
      if (elapsed >= maxSeconds) stopRecording();
    });
  }

  function stopRecording() {
    stopTimer();
    recorder.current?.stop();
  }

  const toggle = useCallback(() => {
    if (status === "recording") stopRecording();
    else if (status === "idle" && !starting.current) void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, supported]);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stopTimer();
      if (recorder.current) recorder.current.onstop = null;
      try {
        recorder.current?.stop();
      } catch {
        // Already stopped.
      }
      release();
    };
  }, []);

  return { status, seconds, progress, error, supported, toggle };
}
