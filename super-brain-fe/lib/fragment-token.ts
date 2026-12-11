"use client";

import { useSyncExternalStore } from "react";

/**
 * Emailed links carry their one-time token in the URL fragment
 * (`/reset-password#token=…`). Fragments are never sent to any server, so the
 * token can't leak into server logs, proxies or Referer headers. This reads it
 * once and then removes it from the address bar and history.
 */
let captured: string | null = null;

function readToken(): string | null {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("token");
  if (fromHash) {
    captured = fromHash;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }
  return captured;
}

const noSubscribe = () => () => {};

/** The token from the link that opened this page, or null (also during server rendering). */
export function useFragmentToken() {
  return useSyncExternalStore(noSubscribe, readToken, () => null);
}

/** Forget the token once it has been used. */
export function clearFragmentToken() {
  captured = null;
}
