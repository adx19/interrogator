// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { MicCheck, type MicDevice, type MicEnv } from "../components/MicCheck";
import {
  ADVICE,
  MIC_CHECK_SECONDS,
  MIC_SENTENCE,
  QUIET_READINGS,
  levelPercent,
} from "../lib/audioCheck";
import { MESSAGES, type Deps, type RecorderLike } from "../lib/spokenAnswer";
import type { Transcriber } from "../lib/transcribe/client";
import { SILENCE_RMS } from "../lib/transcribe/text";

const MAC: MicDevice = { deviceId: "mac", label: "MacBook Pro Microphone" };
const BT: MicDevice = {
  deviceId: "bt",
  label: "Headset (Hands-Free AG Audio)",
};

class FakeRecorder implements RecorderLike {
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  stopped = 0;
  start() {}
  stop() {
    this.stopped += 1;
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    });
  }
}

type Rig = {
  env: MicEnv;
  deps: Partial<Deps>;
  asked: MediaStreamConstraints[];
  tracks: { label: string; stop: ReturnType<typeof vi.fn> }[];
  meterStops: ReturnType<typeof vi.fn>;
  level: (rms: number) => void;
  recorder: FakeRecorder;
  heard: { text: string };
  audio: { samples: Float32Array };
};

function rig(
  devices: MicDevice[] = [MAC, BT],
  over: Partial<MicEnv> = {},
): Rig {
  const asked: MediaStreamConstraints[] = [];
  const tracks: Rig["tracks"] = [];
  const meterStops = vi.fn();
  let onLevel: (rms: number) => void = () => {};
  const recorder = new FakeRecorder();
  const heard = { text: MIC_SENTENCE };
  const audio = {
    samples: Float32Array.from(
      { length: 16000 },
      (_, i) => 0.3 * Math.sin(i / 5),
    ),
  };
  const idOf = (c: MediaStreamConstraints) => {
    const d = (c.audio as MediaTrackConstraints | true)?.valueOf() as
      { deviceId?: { exact?: string; ideal?: string } } | true;
    return d === true ? undefined : (d.deviceId?.exact ?? d.deviceId?.ideal);
  };
  const env: MicEnv = {
    getUserMedia: async (constraints) => {
      asked.push(constraints);
      const id = idOf(constraints) ?? devices[0].deviceId;
      const label = devices.find((d) => d.deviceId === id)?.label ?? "";
      const track = {
        label,
        stop: vi.fn(),
        getSettings: () => ({ deviceId: id }),
      };
      tracks.push(track);
      return {
        getTracks: () => [track],
        getAudioTracks: () => [track],
      } as unknown as MediaStream;
    },
    enumerateDevices: async () => devices,
    meter: (_stream, cb) => {
      onLevel = cb;
      return meterStops;
    },
    ...over,
  };
  const transcriber: Transcriber = {
    load: async () => undefined,
    transcribe: async () => heard.text,
    dispose: () => undefined,
  };
  const deps: Partial<Deps> = {
    supported: true,
    getUserMedia: async () =>
      ({
        getTracks: () => [{ stop: () => undefined }],
      }) as unknown as MediaStream,
    createRecorder: () => recorder,
    decode: async () => ({ channels: [audio.samples], rate: 16000 }),
    transcriber,
    stopSpeech: () => undefined,
  };
  return {
    env,
    deps,
    asked,
    tracks,
    meterStops,
    level: (rms) => act(() => onLevel(rms)),
    recorder,
    heard,
    audio,
  };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(r: Rig) {
  render(<MicCheck env={r.env} deps={r.deps} />);
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Check microphone" })),
  );
}
const tick = () => act(async () => void (await Promise.resolve()));

test("it waits for a click before touching the microphone", () => {
  const r = rig();
  render(<MicCheck env={r.env} deps={r.deps} />);

  expect(
    screen.queryByRole("heading", { name: "Microphone check" }),
  ).not.toBeNull();
  expect(
    screen.queryByRole("button", { name: "Check microphone" }),
  ).not.toBeNull();
  expect(r.asked).toEqual([]);
});

test("checking asks for the default microphone and lists the inputs, with a live level", async () => {
  const r = rig();
  await open(r);

  expect(r.asked).toEqual([{ audio: true }]);
  const picker = screen.queryByRole("combobox", { name: "Microphone" });
  expect(picker).not.toBeNull();
  const options = within(picker as HTMLElement)
    .getAllByRole("option")
    .map((o) => o.textContent);
  expect(options).toEqual([MAC.label, BT.label]);
  expect(
    screen.queryByRole("meter", { name: "Microphone level" }),
  ).not.toBeNull();
});

test("the meter follows the input level", async () => {
  const r = rig();
  await open(r);
  const meter = () => screen.getByRole("meter", { name: "Microphone level" });

  r.level(0);
  expect(meter().getAttribute("aria-valuenow")).toBe("0");
  r.level(0.05);
  expect(meter().getAttribute("aria-valuenow")).toBe(
    String(levelPercent(0.05)),
  );
});

test("a saved microphone is used first and shown as chosen", async () => {
  localStorage.setItem("mic", "bt");
  const r = rig();
  await open(r);

  expect(r.asked).toEqual([{ audio: { deviceId: { ideal: "bt" } } }]);
  expect(
    (screen.getByRole("combobox", { name: "Microphone" }) as HTMLSelectElement)
      .value,
  ).toBe("bt");
});

test("choosing another microphone saves it, releases the old one and listens to the new one", async () => {
  const r = rig();
  await open(r);

  await act(async () =>
    fireEvent.change(screen.getByRole("combobox", { name: "Microphone" }), {
      target: { value: "bt" },
    }),
  );

  expect(localStorage.getItem("mic")).toBe("bt");
  expect(r.tracks[0].stop).toHaveBeenCalled();
  expect(r.meterStops).toHaveBeenCalled();
  expect(r.asked[1]).toEqual({ audio: { deviceId: { exact: "bt" } } });
});

test("too quiet shows after a run of near-silent readings, and clears when speech comes", async () => {
  const r = rig();
  await open(r);
  const message = "Too quiet. Speak up, move closer or raise the input volume.";

  for (let i = 0; i < QUIET_READINGS - 1; i++) r.level(SILENCE_RMS / 4);
  expect(screen.queryByText(message)).toBeNull();
  r.level(SILENCE_RMS / 4);
  expect(screen.queryByText(message)).not.toBeNull();
  r.level(0.05);
  expect(screen.queryByText(message)).toBeNull();
});

test("a Bluetooth headset gets a warning, a laptop microphone does not", async () => {
  const warning =
    "Bluetooth headset mics switch to low call quality and transcribe badly. Use your laptop or a wired mic for best results.";
  const r = rig();
  await open(r);

  expect(screen.queryByText(warning)).toBeNull();
  await act(async () =>
    fireEvent.change(screen.getByRole("combobox", { name: "Microphone" }), {
      target: { value: "bt" },
    }),
  );
  expect(screen.queryByText(warning)).not.toBeNull();
});

test("the sentence test: read it, stop, then see what was heard with a green match", async () => {
  const r = rig();
  await open(r);

  expect(screen.queryByText(MIC_SENTENCE)).not.toBeNull();
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Record the sentence" }),
    ),
  );
  await tick();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Stop" })),
  );
  await tick();
  await tick();

  const result = screen.getByRole("region", { name: "Check result" });
  expect(within(result).queryByText(`“${MIC_SENTENCE}”`)).not.toBeNull();
  expect(within(result).queryByText("Match: 100%")).not.toBeNull();
  expect(result.getAttribute("data-band")).toBe("good");
  expect(within(result).queryByText(ADVICE.good)).not.toBeNull();
});

test("the transcript goes through the glossary before it is scored", async () => {
  const r = rig();
  r.heard.text = MIC_SENTENCE.replace("Postgres", "post-gress");
  await open(r);
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Record the sentence" }),
    ),
  );
  await tick();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Stop" })),
  );
  await tick();
  await tick();

  const result = screen.getByRole("region", { name: "Check result" });
  expect(within(result).queryByText("Match: 100%")).not.toBeNull();
});

test.each([
  ["fair", "Postgres uses a unique index to stop two requests", "Match: 69%"],
  ["poor", "something else entirely", "Match: 0%"],
])("a %s result shows its band and its advice", async (band, text, match) => {
  const r = rig();
  r.heard.text = text;
  await open(r);
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Record the sentence" }),
    ),
  );
  await tick();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Stop" })),
  );
  await tick();
  await tick();

  const result = screen.getByRole("region", { name: "Check result" });
  expect(result.getAttribute("data-band")).toBe(band);
  expect(within(result).queryByText(match)).not.toBeNull();
  expect(
    within(result).queryByText(ADVICE[band as "fair" | "poor"]),
  ).not.toBeNull();
});

test("recording stops by itself at 8 seconds", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  const r = rig();
  await open(r);
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Record the sentence" }),
    ),
  );
  await tick();

  await act(async () => vi.advanceTimersByTime((MIC_CHECK_SECONDS - 1) * 1000));
  expect(r.recorder.stopped).toBe(0);
  await act(async () => vi.advanceTimersByTime(1500));
  expect(r.recorder.stopped).toBe(1);
});

test("the microphone is released as soon as the check ends", async () => {
  const r = rig();
  await open(r);
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Record the sentence" }),
    ),
  );
  await tick();
  expect(r.tracks[0].stop).not.toHaveBeenCalled(); // still listening while it records
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Stop" })),
  );
  await tick();
  await tick();

  expect(r.tracks[0].stop).toHaveBeenCalled();
  expect(r.meterStops).toHaveBeenCalled();
  expect(screen.queryByRole("meter")).toBeNull();
});

test("Stop checking ends the check without a test and releases the microphone", async () => {
  const r = rig();
  await open(r);
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Stop checking" })),
  );

  expect(r.tracks[0].stop).toHaveBeenCalled();
  expect(r.meterStops).toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "Check microphone" }),
  ).not.toBeNull();
});

test("leaving the page releases the microphone", async () => {
  const r = rig();
  render(<MicCheck env={r.env} deps={r.deps} />);
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Check microphone" })),
  );
  cleanup();

  expect(r.tracks[0].stop).toHaveBeenCalled();
  expect(r.meterStops).toHaveBeenCalled();
});

test("a blocked microphone says so and offers no picker", async () => {
  const r = rig([MAC, BT], {
    getUserMedia: async () => {
      throw new DOMException("no", "NotAllowedError");
    },
  });
  await open(r);

  expect(screen.queryByText(MESSAGES.denied)).not.toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
});

test("no speech heard is reported plainly", async () => {
  const r = rig();
  r.audio.samples = new Float32Array(16000);
  await open(r);
  await act(async () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Record the sentence" }),
    ),
  );
  await tick();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Stop" })),
  );
  await tick();
  await tick();

  expect(screen.queryByText(MESSAGES.noSpeech)).not.toBeNull();
});

test("a browser that cannot record says so", () => {
  const r = rig();
  render(<MicCheck env={r.env} deps={{ ...r.deps, supported: false }} />);

  expect(screen.queryByText(MESSAGES.unsupported)).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Check microphone" })).toBeNull();
});
