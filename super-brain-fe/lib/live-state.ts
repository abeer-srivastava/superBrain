"use client";

/** Whether the live update stream is connected. Kept apart from lib/live.ts so hooks can read it without an import cycle. */
import { useSyncExternalStore } from "react";

let connected = false;
const listeners = new Set<() => void>();
export function setConnected(next: boolean) {
  if (next === connected) return;
  connected = next;
  listeners.forEach((l) => l());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the live stream is up (polling can back off). */
export function useLiveConnected() {
  return useSyncExternalStore(subscribe, () => connected, () => false);
}

/** Poll interval: fast while waiting on the server, slow when live events cover it. */
export function pollInterval(live: boolean) {
  return live ? 20_000 : 2_500;
}
