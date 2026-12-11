"use client";

import useSWR, { useSWRConfig } from "swr";
import useSWRInfinite from "swr/infinite";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

const noSubscribe = () => () => {};
import { api, fetcher } from "./api";
import { usePendingDeletes } from "./pending-deletes";
import { pollInterval, useLiveConnected } from "./live-state";
import type { Features, Item, Page, Related, ShareState, Stats, Thread, ThreadSummary, User } from "./types";

export function useMe() {
  const { data, error, isLoading, mutate } = useSWR<{ user: User }>("auth/me", fetcher, { shouldRetryOnError: false });
  return { user: data?.user ?? null, error, isLoading, mutate };
}

export function useFeatures() {
  const { data } = useSWR<Features>("health/features", fetcher, { revalidateOnFocus: false, dedupingInterval: 60_000 });
  return data;
}

export function useStats() {
  return useSWR<Stats>("content/stats", fetcher);
}

export interface LibraryFilter {
  type?: string;
  tag?: string;
  favorite?: boolean;
}

const isProcessing = (i: Item) => i.status === "processing";

/**
 * Every mounted library list registers its bound `mutate` here.
 *
 * SWR's global `mutate(filter)` deliberately skips `useSWRInfinite` caches
 * (their `$inf$` keys), so a filter can never refresh a paginated list. Only
 * the hook's own bound `mutate()` revalidates *all* of its loaded pages, so
 * `useRefreshLibrary` calls these directly.
 */
const libraryRevalidators = new Set<() => Promise<unknown>>();

/** Paginated library with live polling while anything is still processing. */
export function useLibrary(filter: LibraryFilter) {
  const { mutate: globalMutate } = useSWRConfig();
  const live = useLiveConnected();
  const getKey = (index: number, prev: Page<Item> | null) => {
    if (prev && !prev.nextCursor) return null;
    return api.content.listPath({ ...filter, cursor: index === 0 ? undefined : prev?.nextCursor });
  };
  const swr = useSWRInfinite<Page<Item>>(getKey, fetcher, {
    revalidateFirstPage: true,
    // On (re)mount refetch every cached page, not just the first, so a list
    // visited earlier never shows items that changed while it was away.
    revalidateOnMount: true,
    // New items land on the first page, which this interval keeps fresh.
    refreshInterval: (pages) => (pages?.[0]?.items.some(isProcessing) ? pollInterval(live) : 0),
  });
  const { mutate } = swr;

  useEffect(() => {
    const revalidate = () => mutate();
    libraryRevalidators.add(revalidate);
    return () => {
      libraryRevalidators.delete(revalidate);
    };
  }, [mutate]);

  // Items still processing beyond the first page (e.g. a retried old item)
  // need a full revalidation; the interval above only refreshes page one.
  const deepProcessing = !!swr.data?.slice(1).some((p) => p.items.some(isProcessing));
  useEffect(() => {
    if (!deepProcessing) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void mutate();
    }, Math.max(4000, pollInterval(live)));
    return () => clearInterval(t);
  }, [deepProcessing, mutate, live]);

  // Items with a pending (undoable) delete stay hidden even if a refetch returns them.
  const pendingDeletes = usePendingDeletes();
  const items = (swr.data?.flatMap((p) => p.items) ?? []).filter((i) => !pendingDeletes.has(i._id));
  const hasMore = !!swr.data?.[swr.data.length - 1]?.nextCursor;

  // When something finishes processing, AI enrichment may have added tags and
  // changed counts: refresh the sidebar stats and resurfacing too.
  const processingCount = items.filter(isProcessing).length;
  const prevProcessing = useRef(processingCount);
  useEffect(() => {
    if (processingCount < prevProcessing.current) {
      void globalMutate("content/stats");
      void globalMutate("content/resurface");
    }
    prevProcessing.current = processingCount;
  }, [processingCount, globalMutate]);

  return { ...swr, items, hasMore, loadMore: () => swr.setSize(swr.size + 1) };
}

export function useItem(id: string | null) {
  const live = useLiveConnected();
  const swr = useSWR<Item>(id ? `content/${id}` : null, fetcher, {
    refreshInterval: (data) => (data?.status === "processing" ? pollInterval(live) : 0),
  });
  const refresh = useRefreshLibrary();
  const status = swr.data?.status;
  const prevStatus = useRef(status);
  useEffect(() => {
    // Processing just finished on the detail page: lists, counts and tags elsewhere are now stale.
    if (prevStatus.current === "processing" && status && status !== "processing") void refresh();
    prevStatus.current = status;
  }, [status, refresh]);
  return swr;
}

export function useRelated(id: string | null, enabled: boolean) {
  return useSWR<Related[]>(id && enabled ? api.content.relatedPath(id) : null, fetcher, { revalidateOnFocus: false });
}

export function useResurfaced() {
  const swr = useSWR<Item[]>("content/resurface", fetcher, { revalidateOnFocus: false });
  const pendingDeletes = usePendingDeletes();
  return { ...swr, data: swr.data?.filter((i) => !pendingDeletes.has(i._id)) };
}

export function useThreads() {
  return useSWR<ThreadSummary[]>("ask/threads", fetcher);
}

export function useThread(id: string | null) {
  return useSWR<Thread>(id ? `ask/threads/${id}` : null, fetcher, { revalidateOnFocus: false });
}

export function useShare() {
  return useSWR<ShareState>("share", fetcher);
}

/** A change to apply to every cached library list before the server confirms it. */
export interface LibraryChange {
  /** A created or updated item: replaced in place, or added on top of lists it belongs in. */
  upsert?: Item;
  /** A deleted item's id. */
  remove?: string;
}

/** `useSWRInfinite` stores each list under this prefix + its first page's key. */
const INFINITE_PREFIX = "$inf$";
const LIST_PREFIX = `${INFINITE_PREFIX}content?`;

/** Does `item` belong in the list whose first-page key is `listKey` (`content?type=…&tag=…`)? */
function belongsIn(listKey: string, item: Item) {
  const q = new URLSearchParams(listKey.slice(LIST_PREFIX.length));
  const type = q.get("type");
  const tag = q.get("tag");
  return (!type || item.type === type) && (!tag || item.tags.includes(tag)) && (q.get("favorite") !== "true" || item.favorite);
}

function applyChange(pages: Page<Item>[] | undefined, listKey: string, change: LibraryChange) {
  if (!pages?.length) return pages;
  const { upsert, remove } = change;
  const fits = upsert ? belongsIn(listKey, upsert) : false;
  let found = false;
  const next = pages.map((page) => {
    let items = page.items;
    if (remove) items = items.filter((i) => i._id !== remove);
    if (upsert && items.some((i) => i._id === upsert._id)) {
      found = true;
      // Merge, so fields the list has but the response lacks survive.
      items = fits ? items.map((i) => (i._id === upsert._id ? { ...i, ...upsert } : i)) : items.filter((i) => i._id !== upsert._id);
    }
    return items === page.items ? page : { ...page, items };
  });
  if (upsert && fits && !found) next[0] = { ...next[0], items: [upsert, ...next[0].items] };
  return next;
}

/**
 * Apply a change to every cached library list immediately, mounted or not,
 * without waiting for the server. (A string key reaches `$inf$` caches, which a
 * filter-style global `mutate` would skip.)
 */
export function useApplyLibraryChange() {
  const { cache, mutate } = useSWRConfig();
  return useCallback(
    (change: LibraryChange) => {
      for (const key of Array.from(cache.keys())) {
        if (!key.startsWith(LIST_PREFIX)) continue;
        void mutate<Page<Item>[]>(key, (pages) => applyChange(pages, key, change), { revalidate: false });
      }
    },
    [cache, mutate],
  );
}

/**
 * Revalidate every library-shaped cache after a mutation: all mounted library
 * lists (every loaded page), item details, related items, stats and resurfacing.
 * Pass the change to show it instantly while the server catches up.
 */
export function useRefreshLibrary() {
  const { mutate } = useSWRConfig();
  const apply = useApplyLibraryChange();
  return useCallback(
    async (change?: LibraryChange) => {
      if (change) apply(change);
      await Promise.all([
        mutate((key) => typeof key === "string" && key.startsWith("content"), undefined, { revalidate: true }),
        ...Array.from(libraryRevalidators, (revalidate) => revalidate()),
      ]);
    },
    [mutate, apply],
  );
}

/**
 * Forget every cached response. Call when the signed-in user changes
 * (sign in, sign out, account deletion) so one account's library can never
 * flash on screen for another.
 */
export function useClearCache() {
  const { cache } = useSWRConfig();
  return useCallback(() => {
    for (const key of Array.from(cache.keys())) cache.delete(key);
  }, [cache]);
}

export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useIsMac() {
  return useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
}
