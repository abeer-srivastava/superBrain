"use client";

/**
 * Live updates from the server (SSE). When connected, the server tells us the
 * moment an item changes, so lists refresh instantly and polling can relax to
 * a slow safety net. If the stream is unavailable, polling carries on as before.
 */
import { useEffect } from "react";
import { API_BASE } from "./api";
import { useApplyLibraryChange, useRefreshLibrary } from "./hooks";
import { setConnected } from "./live-state";

interface ContentEvent {
  type: "content";
  id: string;
  status?: string;
  deleted?: boolean;
}

/** Open the stream for the signed-in app. Mount once (in the app shell). */
export function useLiveUpdates(enabled: boolean) {
  const refresh = useRefreshLibrary();
  const applyChange = useApplyLibraryChange();

  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    const source = new EventSource(`${API_BASE}/events`);
    let opened = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Processing emits several events per item in quick succession: batch them.
    const scheduleRefresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 300);
    };

    source.onopen = () => {
      setConnected(true);
      // After a reconnect, catch up on anything missed while disconnected.
      if (opened) scheduleRefresh();
      opened = true;
    };
    source.onerror = () => setConnected(false); // the browser retries on its own
    source.addEventListener("content", (e) => {
      try {
        const event = JSON.parse((e as MessageEvent<string>).data) as ContentEvent;
        if (event.deleted) applyChange({ remove: event.id });
      } catch {
        /* malformed event: a refresh still brings us up to date */
      }
      scheduleRefresh();
    });

    return () => {
      clearTimeout(timer);
      source.close();
      setConnected(false);
    };
  }, [enabled, refresh, applyChange]);
}
