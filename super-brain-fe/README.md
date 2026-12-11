# 🖥 SuperBrain Web (Next.js)

The SuperBrain web app: library, item pages, Ask, settings, public share pages and the bookmarklet capture popup.

See the [root README](../README.md) for the full-stack setup and API reference.

## Getting started

Start the backend first (see [`../super-brain-be`](../super-brain-be/README.md)), then:

```bash
npm ci
npm run dev        # http://localhost:3001
```

The app calls the API through its own same-origin proxy (`app/api/v1/[...path]/route.ts`), so the session stays in an httpOnly cookie and no token is ever readable by page scripts. The proxy forwards to `BACKEND_URL` (default `http://localhost:3000`), streams uploads and server-sent events, and adds an `x-request-id` to every request.

## How data stays fresh

Data fetching uses [SWR](https://swr.vercel.app). The pieces that keep every view current without a reload live in `lib/`:

| File | Role |
|---|---|
| `lib/hooks.ts` | Data hooks. `useRefreshLibrary()` revalidates every library list (including paginated `useSWRInfinite` lists, which SWR's filter-style `mutate` skips), item pages, stats and resurfacing. `useApplyLibraryChange()` shows creates, edits and deletes instantly. `useClearCache()` wipes cached data when the signed-in account changes. |
| `lib/live.ts`, `lib/live-state.ts` | One `EventSource` per tab on `/api/v1/events`. Server events trigger a batched refresh. While connected, polling relaxes from 2.5s to 20s as a safety net. |
| `lib/pending-deletes.ts` | Undoable deletes: items are hidden immediately and deleted on the server after 6s. Pending deletes are still sent if the tab closes. |
| `lib/api.ts` | Typed API client. `ApiError` carries `status`, field `errors` and the server `requestId`. Uploads use XHR to report progress. |

Sign in with Google/GitHub uses plain links to `/api/v1/auth/oauth/:provider/start`, shown only for providers listed in `/health/features`. A full-page navigation is required for the provider redirect and its state cookie. Error codes returned to `/signin?error=` are mapped to messages in `components/auth/oauth-buttons.tsx`, and Settings → Connected accounts handles connecting and disconnecting.

Email flows live in `components/auth/recovery.tsx` (the `/forgot-password`, `/reset-password` and `/verify-email` pages). `lib/fragment-token.ts` reads the one-time token from the URL fragment and then removes it from the address bar. Tokens are only redeemed on an explicit click or form submit, never on page load. The app shell shows a "confirm your email" banner until the address is confirmed.

Uploads run two at a time with progress toasts. Files over the server's limit (`/health/features` → `maxUploadMb`) are rejected before uploading. Failed loads show an error with Retry, never a misleading empty state.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 3001 |
| `npm run build` / `npm start` | Production build and serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run test:e2e` | Playwright end-to-end tests |

## End-to-end tests

The tests in `e2e/` run against a live stack. Start the API and `npm run dev` first, then:

```bash
npx playwright install chromium     # once (or use installed Chrome: PW_CHANNEL=chrome)
npm run test:e2e
```

- `E2E_BASE_URL` points the tests at another address (default `http://localhost:3001`).
- Each worker signs up a throwaway account and deletes it afterwards.
- The helpers wait out the API's rate limits instead of failing.
- Email flows (`e2e/recovery.spec.ts`) run when `E2E_MAIL_OUTBOX` points at the API's `MAIL_OUTBOX_DIR`; they read the real emails and follow the links.
- Covered: capture, upload, live updates from another tab or device, size limits, undo delete, account switching, the Google/GitHub sign-in UI (with stubbed feature flags), and a guard against refetch loops.

## Structure

```
app/            routes: (app)/library, item/[id], ask, settings · (auth)/signin, signup · share/[hash] · capture
components/     app shell, sidebar, library, item view, ask, command palette, UI primitives
lib/            API client, data hooks, live updates, theme, formatting
e2e/            Playwright tests
```
