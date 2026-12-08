import { useCallback, useSyncExternalStore } from "react";

// "Voice mode" is remembered per device (localStorage), off until the user turns it on.
const KEY = "voice";
const CHANGED = "voice-mode-changed";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange); // another tab
  window.addEventListener(CHANGED, onChange); // another switch on this page
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false; // storage blocked
  }
}

export function useVoiceMode(): { on: boolean; set: (on: boolean) => void } {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = useCallback((next: boolean) => {
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {
      // Not saved; the setting only lasts until the page is closed.
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return { on, set };
}

/** Whether this browser can read text aloud (the Web Speech API's speechSynthesis). */
export function canReadAloud(): boolean {
  return typeof globalThis.speechSynthesis !== "undefined";
}
