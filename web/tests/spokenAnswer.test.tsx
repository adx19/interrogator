// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  type Deps,
  type RecorderLike,
  useSpokenAnswer,
} from "../lib/spokenAnswer";
import type { Transcriber } from "../lib/transcribe/client";
import { MAX_RECORDING_SECONDS } from "../lib/transcribe/config";

const LOUD = Float32Array.from(
  { length: 16000 },
  (_, i) => 0.3 * Math.sin(i / 5),
);
const QUIET = new Float32Array(16000);

type Control = {
  calls: string[];
  texts: string[];
  track: { stop: ReturnType<typeof vi.fn> };
  recorder: FakeRecorder;
  deps: Deps;
  loadProgress: ((percent: number) => void) | undefined;
  finishLoad: () => void;
  failLoad: (error: Error) => void;
  finishTranscribe: (text: string) => void;
  failTranscribe: (error: Error) => void;
  audio: Float32Array;
};

class FakeRecorder implements RecorderLike {
  mimeType = "audio/webm";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  started = false;
  stopped = 0;
  start() {
    this.started = true;
  }
  stop() {
    this.stopped += 1;
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    });
  }
}

function setup(over: Partial<Deps> = {}, audio = LOUD): Control {
  const calls: string[] = [];
  const control = {
    calls,
    texts: [] as string[],
    track: { stop: vi.fn() },
    recorder: new FakeRecorder(),
    audio,
  } as Control;
  let resolveLoad: () => void = () => {};
  let rejectLoad: (error: Error) => void = () => {};
  let resolveText: (text: string) => void = () => {};
  let rejectText: (error: Error) => void = () => {};
  const transcriber: Transcriber = {
    load: (onProgress) => {
      calls.push("load");
      control.loadProgress = onProgress;
      return new Promise<void>((resolve, reject) => {
        resolveLoad = resolve;
        rejectLoad = reject;
      });
    },
    transcribe: () => {
      calls.push("transcribe");
      return new Promise<string>((resolve, reject) => {
        resolveText = resolve;
        rejectText = reject;
      });
    },
    dispose: () => {},
  };
  control.finishLoad = () => resolveLoad();
  control.failLoad = (error) => rejectLoad(error);
  control.finishTranscribe = (text) => resolveText(text);
  control.failTranscribe = (error) => rejectText(error);
  control.deps = {
    supported: true,
    getUserMedia: async () => {
      calls.push("getUserMedia");
      return { getTracks: () => [control.track] } as unknown as MediaStream;
    },
    createRecorder: () => control.recorder,
    decode: async () => ({ channels: [control.audio], rate: 16000 }),
    transcriber,
    stopSpeech: () => calls.push("stopSpeech"),
    ...over,
  };
  return control;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function mount(control: Control) {
  return renderHook(() =>
    useSpokenAnswer((text) => control.texts.push(text), control.deps),
  );
}

async function recordAndStop(hook: ReturnType<typeof mount>) {
  await act(async () => hook.result.current.toggle());
  await flush();
  await act(async () => hook.result.current.toggle());
  await flush();
}

beforeEach(() =>
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] }),
);
afterEach(() => vi.useRealTimers());

test("starting stops the spoken question before asking for the microphone", async () => {
  const control = setup();
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(control.calls.slice(0, 2)).toEqual(["stopSpeech", "getUserMedia"]);
  expect(hook.result.current.status).toBe("recording");
  expect(control.recorder.started).toBe(true);
});

test("the microphone is not asked for until the button is clicked", () => {
  const control = setup();
  mount(control);

  expect(control.calls).toEqual([]);
});

test("stopping turns the speech into text: glossary applied, model loaded, status in order", async () => {
  const control = setup();
  const hook = mount(control);
  await act(async () => hook.result.current.toggle());
  await flush();

  await act(async () => hook.result.current.toggle());
  await flush();
  expect(hook.result.current.status).toBe("loading");
  expect(control.track.stop).toHaveBeenCalled(); // the microphone is released

  await act(async () => control.finishLoad());
  await flush();
  expect(hook.result.current.status).toBe("transcribing");

  await act(async () =>
    control.finishTranscribe(" It avoids duplicates in post-gress. "),
  );
  await flush();

  expect(control.texts).toEqual(["It avoids duplicates in Postgres."]);
  expect(hook.result.current.status).toBe("idle");
  expect(hook.result.current.error).toBeNull();
});

test("the model starts loading as soon as recording starts, so the download overlaps speaking", async () => {
  const control = setup();
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(control.calls).toContain("load");
});

test("download progress is reported while the model loads", async () => {
  const control = setup();
  const hook = mount(control);
  await recordAndStop(hook);

  await act(async () => control.loadProgress?.(42));

  expect(hook.result.current.progress).toBe(42);
});

test("while transcribing, the elapsed seconds count up", async () => {
  const control = setup();
  const hook = mount(control);
  await recordAndStop(hook);
  await act(async () => control.finishLoad());
  await flush();

  await act(async () => vi.advanceTimersByTime(3000));

  expect(hook.result.current.status).toBe("transcribing");
  expect(hook.result.current.seconds).toBe(3);
});

test("while recording, the elapsed seconds count up", async () => {
  const control = setup();
  const hook = mount(control);
  await act(async () => hook.result.current.toggle());
  await flush();

  await act(async () => vi.advanceTimersByTime(5000));

  expect(hook.result.current.seconds).toBe(5);
});

test("a recording stops by itself at the 3 minute cap", async () => {
  const control = setup();
  const hook = mount(control);
  await act(async () => hook.result.current.toggle());
  await flush();

  await act(async () =>
    vi.advanceTimersByTime((MAX_RECORDING_SECONDS - 1) * 1000),
  );
  expect(control.recorder.stopped).toBe(0);
  await act(async () => vi.advanceTimersByTime(1500));

  expect(control.recorder.stopped).toBe(1);
});

test("a recording asks for the microphone saved on the Start briefing", async () => {
  localStorage.setItem("mic", "usb-2");
  const asked: MediaStreamConstraints[] = [];
  const control = setup({
    getUserMedia: async (constraints) => {
      asked.push(constraints);
      return { getTracks: () => [control.track] } as unknown as MediaStream;
    },
  });
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(asked).toEqual([{ audio: { deviceId: { ideal: "usb-2" } } }]);
  localStorage.clear();
});

test("with no saved microphone it asks for the default one", async () => {
  localStorage.clear();
  const asked: MediaStreamConstraints[] = [];
  const control = setup({
    getUserMedia: async (constraints) => {
      asked.push(constraints);
      return { getTracks: () => [control.track] } as unknown as MediaStream;
    },
  });
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(asked).toEqual([{ audio: true }]);
});

test("a shorter limit can be set, and then the recording stops there", async () => {
  const control = setup();
  const hook = renderHook(() =>
    useSpokenAnswer((text) => control.texts.push(text), control.deps, {
      maxSeconds: 8,
    }),
  );
  await act(async () => hook.result.current.toggle());
  await flush();

  await act(async () => vi.advanceTimersByTime(7 * 1000));
  expect(control.recorder.stopped).toBe(0);
  await act(async () => vi.advanceTimersByTime(1500));

  expect(control.recorder.stopped).toBe(1);
});

test("a silent recording is not sent to the model and says so", async () => {
  const control = setup({}, QUIET);
  const hook = mount(control);

  await recordAndStop(hook);

  expect(control.calls).not.toContain("transcribe");
  expect(control.texts).toEqual([]);
  expect(hook.result.current.status).toBe("idle");
  expect(hook.result.current.error).toBe(
    "No speech was heard. Try again, closer to the microphone, or type your answer.",
  );
});

test.each(["[BLANK_AUDIO]", " you", "(silence)", "  "])(
  "a made-up transcript %j is dropped with the no-speech message",
  async (invented) => {
    const control = setup();
    const hook = mount(control);
    await recordAndStop(hook);
    await act(async () => control.finishLoad());
    await flush();

    await act(async () => control.finishTranscribe(invented));
    await flush();

    expect(control.texts).toEqual([]);
    expect(hook.result.current.error).toMatch(/^No speech was heard/);
  },
);

test("microphone blocked is said plainly and nothing is recorded", async () => {
  const control = setup({
    getUserMedia: async () => {
      throw new DOMException("denied", "NotAllowedError");
    },
  });
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(hook.result.current.error).toBe(
    "Microphone access is blocked. Allow it in your browser's site settings, or type your answer.",
  );
  expect(hook.result.current.status).toBe("idle");
  expect(control.recorder.started).toBe(false);
});

test("no microphone is said plainly", async () => {
  const control = setup({
    getUserMedia: async () => {
      throw new DOMException("none", "NotFoundError");
    },
  });
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(hook.result.current.error).toBe(
    "No microphone was found. Connect one, or type your answer.",
  );
});

test("a microphone that cannot start is said plainly", async () => {
  const control = setup({
    getUserMedia: async () => {
      throw new DOMException("busy", "NotReadableError");
    },
  });
  const hook = mount(control);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(hook.result.current.error).toBe(
    "The microphone could not be started. Check that no other app is using it, or type your answer.",
  );
});

test("a browser that cannot record says so and never asks for the microphone", async () => {
  const control = setup({ supported: false });
  const hook = mount(control);
  expect(hook.result.current.supported).toBe(false);

  await act(async () => hook.result.current.toggle());
  await flush();

  expect(hook.result.current.error).toBe(
    "This browser can't record audio here. You can still type your answer.",
  );
  expect(control.calls).not.toContain("getUserMedia");
});

test("a failed model download is said plainly and nothing is added", async () => {
  const control = setup();
  const hook = mount(control);
  await recordAndStop(hook);

  const { TranscribeError } = await import("../lib/transcribe/client");
  await act(async () =>
    control.failLoad(new TranscribeError("model", "network")),
  );
  await flush();

  expect(hook.result.current.error).toBe(
    "The speech model could not be downloaded. Check your connection and try again, or type your answer.",
  );
  expect(hook.result.current.status).toBe("idle");
  expect(control.texts).toEqual([]);
});

test("a recording that cannot be turned into text is said plainly", async () => {
  const control = setup();
  const hook = mount(control);
  await recordAndStop(hook);
  await act(async () => control.finishLoad());
  await flush();

  const { TranscribeError } = await import("../lib/transcribe/client");
  await act(async () =>
    control.failTranscribe(new TranscribeError("failed", "bad")),
  );
  await flush();

  expect(hook.result.current.error).toBe(
    "That recording could not be turned into text. Try again, or type your answer.",
  );
  expect(control.texts).toEqual([]);
});

test("a recording that cannot be decoded is said plainly", async () => {
  const control = setup({
    decode: async () => {
      throw new Error("bad audio");
    },
  });
  const hook = mount(control);

  await recordAndStop(hook);

  expect(hook.result.current.error).toBe(
    "That recording could not be turned into text. Try again, or type your answer.",
  );
});

test("a new recording clears the old error, and a second recording adds a second text", async () => {
  const control = setup();
  const hook = mount(control);
  await recordAndStop(hook);
  await act(async () => control.finishLoad());
  await flush();
  await act(async () => control.finishTranscribe("first part"));
  await flush();

  await act(async () => hook.result.current.toggle());
  await flush();
  expect(hook.result.current.error).toBeNull();
  await act(async () => hook.result.current.toggle());
  await flush();
  await act(async () => control.finishLoad());
  await flush();
  await act(async () => control.finishTranscribe("second part"));
  await flush();

  expect(control.texts).toEqual(["first part", "second part"]);
});

test("leaving while transcribing adds nothing to the next question's box", async () => {
  const control = setup();
  const hook = mount(control);
  await recordAndStop(hook);
  await act(async () => control.finishLoad());
  await flush();

  hook.unmount();
  await act(async () => control.finishTranscribe("late words"));
  await flush();

  expect(control.texts).toEqual([]);
});

test("leaving while recording releases the microphone and adds nothing", async () => {
  const control = setup();
  const hook = mount(control);
  await act(async () => hook.result.current.toggle());
  await flush();

  hook.unmount();
  await flush();

  expect(control.track.stop).toHaveBeenCalled();
  expect(control.calls).not.toContain("transcribe");
  expect(control.texts).toEqual([]);
});
