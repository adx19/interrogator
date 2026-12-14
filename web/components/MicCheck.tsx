"use client";

import { useEffect, useRef, useState } from "react";

import {
  ADVICE,
  MIC_CHECK_SECONDS,
  MIC_SENTENCE,
  bandFor,
  isBluetoothLabel,
  levelPercent,
  matchScore,
  tooQuiet,
} from "../lib/audioCheck";
import { audioConstraints, saveMic } from "../lib/micChoice";
import {
  type Deps,
  MESSAGES,
  micMessage,
  useSpokenAnswer,
} from "../lib/spokenAnswer";
import { SILENCE_RMS } from "../lib/transcribe/text";

export type MicDevice = { deviceId: string; label: string };

/** What the check needs from the browser, so tests can supply fakes. */
export type MicEnv = {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  enumerateDevices(): Promise<MicDevice[]>;
  /** Calls onLevel about ten times a second with the input's loudness (RMS, 0 to 1);
   * returns a function that stops listening. */
  meter(stream: MediaStream, onLevel: (rms: number) => void): () => void;
};

const browserEnv: MicEnv = {
  getUserMedia: (constraints) =>
    navigator.mediaDevices.getUserMedia(constraints),
  enumerateDevices: async () =>
    (await navigator.mediaDevices.enumerateDevices())
      .filter((device) => device.kind === "audioinput")
      .map(({ deviceId, label }) => ({ deviceId, label })),
  meter: (stream, onLevel) => {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const context = new Context();
    void context.resume(); // Safari starts it suspended
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buffer);
      let sum = 0;
      for (const sample of buffer) sum += sample * sample;
      onLevel(Math.sqrt(sum / buffer.length));
    }, 100);
    return () => {
      clearInterval(timer);
      void context.close();
    };
  },
};

const BLUETOOTH_WARNING =
  "Bluetooth headset mics switch to low call quality and transcribe badly. Use your laptop or a wired mic for best results.";
const TOO_QUIET = "Too quiet. Speak up, move closer or raise the input volume.";
const BAND_LABEL = { good: "Good", fair: "Fair", poor: "Poor" } as const;
const BAND_BORDER = {
  good: "border-l-pass",
  fair: "border-l-waitlist",
  poor: "border-l-fail",
} as const;

/** Voice mode only. Pick the microphone, watch its level, then read a sentence and see
 * how well it was heard. The microphone is let go as soon as the check ends. */
export function MicCheck({
  env = browserEnv,
  deps,
}: {
  env?: MicEnv;
  deps?: Partial<Deps>;
}) {
  const [live, setLive] = useState(false);
  const [devices, setDevices] = useState<MicDevice[]>([]);
  const [selected, setSelected] = useState("");
  const [trackLabel, setTrackLabel] = useState("");
  const [level, setLevel] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<{ heard: string; score: number } | null>(
    null,
  );

  const stream = useRef<MediaStream | null>(null);
  const stopMeter = useRef<(() => void) | null>(null);
  const levels = useRef<number[]>([]);
  const testRan = useRef(false);

  const spoken = useSpokenAnswer(
    (heard) => setResult({ heard, score: matchScore(MIC_SENTENCE, heard) }),
    deps,
    { maxSeconds: MIC_CHECK_SECONDS },
  );

  function release() {
    stopMeter.current?.();
    stopMeter.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    levels.current = [];
  }

  async function listen(constraints: MediaStreamConstraints) {
    release();
    const media = await env.getUserMedia(constraints);
    stream.current = media;
    const track = media.getAudioTracks()[0];
    setTrackLabel(track?.label ?? "");
    stopMeter.current = env.meter(media, (rms) => {
      levels.current = [...levels.current.slice(-59), rms];
      setLevel(rms);
      setQuiet(tooQuiet(levels.current));
    });
    return track?.getSettings?.().deviceId ?? "";
  }

  async function start() {
    setProblem(null);
    setResult(null);
    try {
      const active = await listen(audioConstraints());
      const inputs = await env.enumerateDevices(); // labels exist once permission is given
      setDevices(inputs);
      setSelected(
        inputs.find((d) => d.deviceId === active)?.deviceId ??
          inputs[0]?.deviceId ??
          "",
      );
      setLive(true);
    } catch (caught) {
      release();
      setProblem(micMessage(caught));
    }
  }

  async function choose(id: string) {
    setSelected(id);
    saveMic(id);
    setProblem(null);
    try {
      await listen({ audio: { deviceId: { exact: id } } });
    } catch (caught) {
      release();
      setLive(false);
      setProblem(micMessage(caught));
    }
  }

  function stopChecking() {
    release();
    setLive(false);
    setQuiet(false);
    setLevel(0);
  }

  function record() {
    setResult(null);
    testRan.current = true;
    spoken.toggle();
  }

  // The check ends when the sentence test ends: let the microphone go straight away.
  useEffect(() => {
    if (spoken.status !== "idle") testRan.current = true;
    else if (testRan.current && live) {
      testRan.current = false;
      stopChecking();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spoken.status]);

  useEffect(() => release, []);

  if (!spoken.supported) {
    return (
      <div className="flex flex-col gap-3">
        <h3 className="font-heading text-[17px] font-semibold">
          Microphone check
        </h3>
        <p className="text-muted">{MESSAGES.unsupported}</p>
      </div>
    );
  }

  const label =
    devices.find((d) => d.deviceId === selected)?.label || trackLabel;
  const recording = spoken.status === "recording";
  const working =
    spoken.status === "loading" || spoken.status === "transcribing";
  const band = result ? bandFor(result.score) : null;
  const error = problem ?? spoken.error;

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-heading text-[17px] font-semibold">
        Microphone check
      </h3>
      {!live && (
        <>
          <p className="text-muted">
            Choose your microphone, watch its level, then read one sentence to
            see how well it is heard.
          </p>
          <div>
            <button
              type="button"
              onClick={() => void start()}
              disabled={working}
              className="btn-secondary min-h-10"
            >
              Check microphone
            </button>
          </div>
        </>
      )}

      {live && (
        <>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Microphone
            <select
              value={selected}
              onChange={(event) => void choose(event.target.value)}
              disabled={recording || working}
              className="input min-h-10 text-text"
            >
              {devices.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label || `Microphone ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
          <div
            role="meter"
            aria-label="Microphone level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={levelPercent(level)}
            className="relative h-2.5 overflow-hidden rounded-full bg-surface-2"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-100"
              style={{ width: `${levelPercent(level)}%` }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-y-0 w-px bg-muted"
              style={{ left: `${levelPercent(SILENCE_RMS)}%` }}
            />
          </div>
          <p role="status" className="min-h-5 text-sm text-fail">
            {quiet ? TOO_QUIET : ""}
          </p>
          {isBluetoothLabel(label) && (
            <p className="notice">{BLUETOOTH_WARNING}</p>
          )}

          <div className="flex flex-col gap-2 rounded-control border border-border bg-surface-2 px-4 py-3.5">
            <p className="text-sm text-muted">Read this sentence</p>
            <p className="font-heading text-lg leading-snug">{MIC_SENTENCE}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {working ? (
              <p role="status" className="text-muted">
                {spoken.status === "loading"
                  ? spoken.progress === null
                    ? "Getting the speech model ready…"
                    : `Getting the speech model ready… ${spoken.progress}%`
                  : "Turning your speech into text…"}
              </p>
            ) : (
              <button
                type="button"
                onClick={record}
                className={`${recording ? "btn-danger" : "btn-primary"} min-h-10`}
              >
                {recording ? "Stop" : "Record the sentence"}
              </button>
            )}
            {recording && (
              <span className="text-sm text-muted">
                {spoken.seconds} of {MIC_CHECK_SECONDS} seconds
              </span>
            )}
            {!recording && !working && (
              <button
                type="button"
                onClick={stopChecking}
                className="flex min-h-10 items-center px-2 text-muted hover:text-text"
              >
                Stop checking
              </button>
            )}
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="text-fail">
          {error}
        </p>
      )}

      {result && band && (
        <section
          aria-label="Check result"
          data-band={band}
          className={`flex flex-col gap-1.5 rounded-control border border-border border-l-4 bg-surface-2 px-4 py-3.5 ${BAND_BORDER[band]}`}
        >
          <p className="text-sm text-muted">What we heard</p>
          <p className="leading-snug">“{result.heard}”</p>
          <p className="font-semibold">Match: {result.score}%</p>
          <p>
            <span className="font-semibold">{BAND_LABEL[band]}.</span>{" "}
            {ADVICE[band]}
          </p>
        </section>
      )}
    </div>
  );
}
