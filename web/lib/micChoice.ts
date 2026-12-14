// The microphone chosen on the Start briefing is remembered per device (localStorage)
// and used for every recording.
const KEY = "mic";

export function getSavedMic(): string | null {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null; // storage blocked
  }
}

export function saveMic(id: string | null): void {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    // Not saved; the choice only lasts until the page is closed.
  }
}

/** The saved microphone is preferred, not required: if it was unplugged the browser falls
 * back to the default instead of failing. */
export function audioConstraints(): MediaStreamConstraints {
  const id = getSavedMic();
  return id ? { audio: { deviceId: { ideal: id } } } : { audio: true };
}
