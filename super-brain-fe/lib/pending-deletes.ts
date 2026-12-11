"use client";

/**
 * Deletes that wait a few seconds so they can be undone.
 *
 * The item disappears from every list at once (lists filter out pending ids),
 * but the server only deletes it when the undo window closes. If the page is
 * closed during the window, the delete is still sent (keepalive), so leaving
 * never silently cancels what you asked for.
 */
import { useSyncExternalStore } from "react";

interface Pending {
  timer: ReturnType<typeof setTimeout>;
  commit: (opts?: { keepalive?: boolean }) => Promise<void>;
  committing: boolean;
}

const pending = new Map<string, Pending>();
const EMPTY: ReadonlySet<string> = new Set();
let snapshot: ReadonlySet<string> = EMPTY;
const listeners = new Set<() => void>();

function emit() {
  snapshot = pending.size ? new Set(pending.keys()) : EMPTY;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Ids whose deletion is pending; hide these from lists. */
export function usePendingDeletes() {
  return useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
}

async function run(id: string, opts?: { keepalive?: boolean }) {
  const p = pending.get(id);
  if (!p || p.committing) return;
  p.committing = true;
  clearTimeout(p.timer);
  try {
    await p.commit(opts);
  } finally {
    // Only now stop hiding it: if the delete failed, it reappears on refresh.
    pending.delete(id);
    emit();
  }
}

/**
 * Hide `id` now and run `commit` after `delayMs`. Returns `undo`, which
 * cancels the delete and reports whether it was still possible.
 */
export function deferDelete(id: string, delayMs: number, commit: Pending["commit"]): () => boolean {
  if (pending.has(id)) return () => false;
  pending.set(id, { timer: setTimeout(() => void run(id), delayMs), commit, committing: false });
  emit();
  return () => {
    const p = pending.get(id);
    if (!p || p.committing) return false;
    clearTimeout(p.timer);
    pending.delete(id);
    emit();
    return true;
  };
}

if (typeof window !== "undefined") {
  // Closing or navigating away from the app: send what's pending right away.
  window.addEventListener("pagehide", () => {
    for (const id of Array.from(pending.keys())) void run(id, { keepalive: true });
  });
}
