import { useCallback, useEffect, useSyncExternalStore } from "react";

import { toSpeakable } from "./speakable";
import { canReadAloud } from "./voice";

// Whether the browser is speaking right now, shared by every user of the hook.
let speakingNow = false;
const listeners = new Set<() => void>();
function setSpeaking(value: boolean) {
  speakingNow = value;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function stopSpeech() {
  if (!canReadAloud()) return;
  globalThis.speechSynthesis.cancel();
  setSpeaking(false);
}

function speak(text: string) {
  if (!canReadAloud()) return;
  const synth = globalThis.speechSynthesis;
  synth.cancel(); // never two questions at once
  const utterance = new SpeechSynthesisUtterance(toSpeakable(text));
  const english = synth.getVoices().find((v) => v.lang.startsWith("en"));
  utterance.voice = english ?? null;
  utterance.lang = english?.lang ?? "en-US";
  utterance.rate = 1;
  const done = () => setSpeaking(false);
  utterance.onend = done;
  utterance.onerror = done;
  setSpeaking(true);
  synth.speak(utterance);
}

/** Reads text aloud with the browser's own voices while enabled. A new text, turning it
 * off, or leaving the page stops the old speech; replay and stop are for buttons. */
export function useReadAloud(text: string | null, enabled: boolean) {
  const speaking = useSyncExternalStore(
    subscribe,
    () => speakingNow,
    () => false,
  );

  useEffect(() => {
    if (enabled && text) speak(text);
    return stopSpeech;
  }, [text, enabled]);

  const replay = useCallback(() => {
    if (text) speak(text);
  }, [text]);

  return { supported: canReadAloud(), speaking, replay, stop: stopSpeech };
}
