# 🧠 SuperBrain

An AI-powered personal knowledge vault. Save links, PDFs, images and notes: SuperBrain extracts the text, summarizes and tags it, embeds it into a vector database, and lets you search by meaning and ask natural-language questions over everything you've saved (RAG, Retrieval-Augmented Generation).

---

## Stack

| Layer | Tech |
|---|---|
| **Frontend** | Next.js 16, React 19, SWR, Tailwind CSS v4, Framer Motion |
| **Backend** | NestJS 11 (TypeScript) |
| **Database** | MongoDB (users, content metadata, conversations) |
| **Vector DB** | Qdrant (semantic search embeddings) |
| **Queue & events** | BullMQ + Redis (background processing, live update fan-out) |
| **Embeddings** | `Xenova/all-MiniLM-L6-v2` via transformers.js (local, 384d, no API cost) |
| **LLM** | Google Gemini (summaries, tags, image reading, answers). Optional: everything else works without it |
| **Testing** | Jest (backend unit), Playwright (end-to-end) |

---

## Features

- **Save anything**: links, PDFs, images and notes, from one capture bar, drag-and-drop, paste, the ⌘K palette, or a bookmarklet
- **Auto-extraction**: web pages (Cheerio), PDFs, YouTube transcripts, image reading
- **AI enrichment**: titles, summaries, key points and tags (when Gemini is configured)
- **Hybrid search**: semantic (vector) + keyword search, fused by rank
- **Ask**: answers grounded in your own library, with cited sources and saved conversations
- **Connections & resurfacing**: related items for each save, plus "worth revisiting" picks
- **Live updates**: new and processed items appear instantly in every open tab, with no reload needed
- **Undo delete**: deletions can be undone for a few seconds
- **Public page**: optionally share a read-only page of non-private items via a rotatable link
- **Your data**: full JSON export and complete account deletion
- **Email verification & password reset**: confirmation links on sign-up, "Forgot password?" with one-time links, and security notices when a password changes
- **Sign in with Google or GitHub**: optional, alongside username and password; connect or disconnect providers in Settings
- **Privacy**: httpOnly session cookies, per-user data isolation, private by default

---

## Quick Start (Local)

### 1. Configure the backend

```bash
cp super-brain-be/.env.example super-brain-be/.env
```

Set `GEMINI_API_KEY` in `super-brain-be/.env` (optional: without it, saving, search and connections still work; summaries and answers are off). The example config uses Redis at `127.0.0.1:6380` when the backend runs directly on your computer.

### 2. Start infrastructure

```bash
docker compose up -d mongodb qdrant redis
```

Compose publishes the Redis container on host port `6380` because host port `6379` may already be used by a local Redis service. Inside Docker, Redis remains available as `redis:6379`.

### 3. Run the backend

```bash
cd super-brain-be
npm ci
npm run start:dev
```

The first start downloads the embedding model (~90 MB) once.

### 4. Run the frontend

```bash
cd super-brain-fe
npm ci
npm run dev
```

| | URL |
|---|---|
| Frontend | http://localhost:3001 |
| Backend API | http://localhost:3000/api/v1 |
| Health check | http://localhost:3000/api/v1/health/ready |

---

## Full Stack with Docker

```bash
# Copy and configure the backend environment once
cp super-brain-be/.env.example super-brain-be/.env
# Set GEMINI_API_KEY, a random JWT_SECRET (at least 32 characters),
# and ALLOWED_ORIGINS=http://localhost:4000 in super-brain-be/.env

# Build and start the complete stack
docker compose up -d --build

# Frontend: http://localhost:4000
# Backend:  http://localhost:3000
```

In the full Docker stack, the backend connects to Redis using the Compose service name `redis` on port `6379`. Do not set its container host to `127.0.0.1`; that would point back to the backend container itself.

---

## Environment Variables

### Backend (`super-brain-be/.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `MONGO_URL` | ✅ | `mongodb://127.0.0.1:27017/superbrain` | MongoDB connection string |
| `QDRANT_URL` | ✅ | `http://127.0.0.1:6333` | Qdrant URL |
| `QDRANT_API_KEY` | Cloud only | | Qdrant Cloud API key |
| `QDRANT_COLLECTION` | No | `secondbrain` | Vector collection name |
| `REDIS_URL` | No | | Redis URL (`redis://` or `rediss://`); alternatively `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` |
| `QUEUE_PREFIX` | No | `superbrain` | Prefix for queue and event keys in Redis |
| `JWT_SECRET` | Prod | dev-only fallback | Session signing secret, at least 32 random characters in production |
| `SESSION_TTL_DAYS` | No | `14` | Session lifetime |
| `GEMINI_API_KEY` | No | | Google Gemini key; enables summaries, tags, image reading and answers |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model |
| `ALLOWED_ORIGINS` | Prod | | Comma-separated web app origin(s), used for CORS and CSRF checks |
| `TRUST_PROXY` | No | `1` | Express "trust proxy" hops, or `false` |
| `MAX_UPLOAD_MB` | No | `15` | Upload size limit (max 100); the web app reads it to reject large files early |
| `UPLOAD_DIR` | No | `uploads` | Where uploaded files are stored |
| `ALLOW_PRIVATE_FETCH` | Dev only | `false` | Let the link fetcher reach private network addresses. Refused in production |
| `PUBLIC_APP_URL` | Prod | `http://localhost:3001` | Public origin of the web app; emailed links and OAuth redirect URIs are built from it (must be `https://` in production when OAuth is on) |
| `SMTP_URL` | For email in prod | | SMTP connection URL (e.g. `smtps://USER:PASS@smtp.resend.com:465`). Without it, development logs emails and production turns email features off |
| `MAIL_FROM` | With `SMTP_URL` | | Sender, e.g. `SuperBrain <no-reply@your-domain>` |
| `MAIL_OUTBOX_DIR` | Dev/test only | | Also write each email as JSON to this folder (end-to-end tests follow links from it). Refused in production |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | | Enables "Continue with Google" (set both or neither) |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | No | | Enables "Continue with GitHub" (set both or neither) |
| `PORT` | No | `3000` | API port |

The API refuses to start in production with an unsafe configuration (weak `JWT_SECRET`, missing `ALLOWED_ORIGINS`, or `ALLOW_PRIVATE_FETCH` on).

### Frontend (`super-brain-fe/.env.local`)

| Variable | Required | Description |
|---|---|---|
| `BACKEND_URL` | Docker only | Backend origin used by the same-origin API proxy (default `http://localhost:3000`; Compose sets `http://backend:3000`) |

---

## Email: verification & password reset

Any SMTP provider works (Resend, Postmark, Amazon SES, Mailgun, SendGrid…). Set `SMTP_URL`, `MAIL_FROM` and `PUBLIC_APP_URL`. Without `SMTP_URL`, development prints each email, links included, to the API console. Production hides "Forgot password?" and the confirmation banner instead.

**Flows**
- **Sign-up** sends a confirmation link (valid for 24 hours). Until it's confirmed, the app shows a banner with "Send link", and Settings → Profile shows the status.
- **Forgot password** emails a reset link (valid for 30 minutes, single use). Setting a new password signs out every device, signs you in, marks the email as confirmed, and emails a "your password was changed" notice. Changing your password in Settings sends the same notice.

**Security**
- **Tokens:** 256 random bits each, stored only as SHA-256 hashes, redeemed atomically exactly once, and auto-expired by a MongoDB TTL index.
- **Links put the token in the URL fragment (`#token=…`).** Browsers never send fragments to servers, so tokens can't leak through server logs, proxies or `Referer` headers. The page also removes the token from the address bar after reading it.
- **Opening a link doesn't use it.** The token is only spent when you click *Confirm* or submit a new password, because email security scanners open links automatically.
- **No account enumeration.** "Forgot password" gives the same response whether or not the email exists, and does the lookup and sending after responding, so timing reveals nothing.
- **Limits:** per IP, plus per account (one email a minute, three an hour, for each kind).
- **A link only works for the address it was sent to.**
- **Confirmed emails make Google/GitHub auto-linking safe:** someone who pre-registers your address can never confirm it. If that has happened to you, "Forgot password" takes the account back and signs the intruder out.

---

## Sign in with Google & GitHub

Both are optional and independent. A provider's button appears only once both its client ID and secret are set.

**Google**
1. Go to [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials) → *Create credentials* → *OAuth client ID* → *Web application*.
2. Add an authorized redirect URI: `<PUBLIC_APP_URL>/api/v1/auth/oauth/google/callback` (locally `http://localhost:3001/api/v1/auth/oauth/google/callback`).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `super-brain-be/.env`.

**GitHub**
1. Go to [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers) → *New OAuth App*.
2. Set the callback URL to `<PUBLIC_APP_URL>/api/v1/auth/oauth/github/callback`.
3. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

In production, also set `PUBLIC_APP_URL=https://your-app-domain`. The redirect URI goes through the web app's same-origin proxy, so the session cookie stays first-party.

**Security model**
- **Authorization code flow with PKCE (S256), plus a `state` value.** Both live in a signed, httpOnly, 10-minute cookie bound to the browser and scoped to `/api/v1/auth/oauth`. The cookie is single-use and cleared on every callback.
- **Google:** the OIDC `nonce`, issuer, audience and expiry of the ID token are all checked.
- **GitHub:** accounts are identified by the permanent numeric user id, never the login, which can be renamed.
- **Verified emails only.** Google requires `email_verified`. GitHub uses the verified primary email; unverified and `noreply` addresses are ignored.
- **No silent account takeover.** A provider login never attaches itself to an existing password account with the same email, because password sign-ups don't prove email ownership (this blocks pre-account hijacking). Those users sign in with their password and click *Connect* under Settings → Connected accounts. Automatic linking only happens when the existing account's email was itself verified by a provider.
- **Redirect targets** after sign-in are same-site relative paths only, so the flow can't be used as an open redirect.
- **Provider tokens are used once and never stored.**
- **Passwordless accounts:**
  - Setting a first password or deleting the account requires a sign-in within the last 10 minutes; deletion also requires typing your username. Otherwise you're asked to confirm with your provider again.
  - You can't disconnect your last way to sign in.
- Sign-in endpoints are rate-limited, and failures redirect back with a clear reason instead of an error page.

---

## Architecture

```
Browser ──(same origin, httpOnly cookie)──▶ Next.js app (port 3001)
                                              └─ /api/v1/* proxy  (streams uploads & SSE, adds x-request-id)
                                                    │
                                                    ▼
                                     NestJS API (port 3000, /api/v1)
   ├── Auth        signup / signin / signout, cookie sessions (JWT)
   ├── Content     CRUD, uploads, stats, resurfacing  ──▶ BullMQ "ingest" queue
   │                                                        │
   │                 IngestionProcessor ◀───────────────────┘
   │                   extract (Cheerio / PDF / YouTube / image)
   │                   → enrich (Gemini, optional)
   │                   → chunk → embed (local MiniLM) → Qdrant
   ├── Search      hybrid search, related items, Ask (RAG, streamed over SSE), threads
   ├── Events      per-user live updates (SSE) fanned out via Redis pub/sub
   ├── Share       public page toggle / rotate, public read endpoint
   ├── Account     profile, password, export, delete everything
   ├── Health      liveness, readiness, feature flags
   └── Maintenance migrations, stuck-processing sweeper
```

**How the UI stays current.** Every write announces itself on the user's event stream. Open tabs refresh their lists, item pages, counts and tags as soon as an item is created, processed, edited or deleted. If the stream is unavailable, the app falls back to polling items that are still processing.

**Reliability.**
- Failed jobs retry with jittered exponential backoff.
- A sweeper marks items stuck in "processing" (for example after a worker crash) as failed, so they can be retried from the UI.
- Every request carries an `x-request-id` that appears in error responses and server logs.

---

## API Endpoints

All paths are prefixed with `/api/v1`. Authenticated routes accept the `sb_session` cookie (web app) or an `Authorization: Bearer` token.

### Auth
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/auth/signup` | — | Register |
| `POST` | `/auth/signin` | — | Sign in (username or email) |
| `POST` | `/auth/signout` | — | Clear this session |
| `POST` | `/auth/signout-all` | ✅ | Revoke every session on every device |
| `GET` | `/auth/me` | ✅ | Current user (`hasPassword`, connected `identities`) |
| `POST` | `/auth/password/forgot` | — | Email a reset link (always `202`, whether or not the account exists) |
| `POST` | `/auth/password/reset` | — | Set a new password from a link token; signs out other devices, signs this one in |
| `POST` | `/auth/email/verify` | — | Confirm an email address from a link token |
| `POST` | `/auth/email/resend` | ✅ | Send a new confirmation link |
| `GET` | `/auth/oauth/:provider/start` | — | Begin Google/GitHub sign-in (`?next=`), or connect a provider to the signed-in account (`?link=1`) |
| `GET` | `/auth/oauth/:provider/callback` | — | Provider redirect target; signs in and redirects to `next` |
| `DELETE` | `/auth/oauth/:provider` | ✅ | Disconnect a provider (refused if it's your only way to sign in) |

### Content
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/content` | ✅ | List (cursor pagination; filter by `type`, `tag`, `favorite`) |
| `POST` | `/content` | ✅ | Save a link or note |
| `POST` | `/content/upload` | ✅ | Upload a PDF or image (multipart `file`) |
| `GET` | `/content/stats` | ✅ | Counts, words, top tags |
| `GET` | `/content/resurface` | ✅ | Today's "worth revisiting" picks |
| `GET` | `/content/:id` | ✅ | One item, with full text |
| `PATCH` | `/content/:id` | ✅ | Edit title, tags, favorite, privacy, notes, note text |
| `POST` | `/content/:id/reprocess` | ✅ | Extract and index again |
| `DELETE` | `/content/:id` | ✅ | Delete item, vectors and file |
| `GET` | `/content/:id/file` | ✅ | Download the uploaded file (owner only) |
| `GET` | `/content/:id/related` | ✅ | Semantically related items |
| `POST` | `/content/reindex` | ✅ | Re-embed the whole library (background) |

### Search & Ask
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/search?q=...` | ✅ | Hybrid semantic + keyword search |
| `POST` | `/ask` | ✅ | Ask a question; answer streamed over SSE with sources |
| `GET` | `/ask/threads` | ✅ | Saved conversations |
| `GET` | `/ask/threads/:id` | ✅ | One conversation |
| `PATCH` | `/ask/threads/:id` | ✅ | Rename |
| `DELETE` | `/ask/threads/:id` | ✅ | Delete |

### Live updates
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/events` | ✅ | SSE stream of `content` events (`{ id, status?, deleted? }`), ids only |

### Sharing
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/share` | ✅ | Sharing state |
| `POST` | `/share` | ✅ | Turn the public page on or off |
| `POST` | `/share/rotate` | ✅ | Issue a new public link |
| `GET` | `/public/:hash` | — | Public page content |

### Account
| Method | Path | Auth | Description |
|---|---|---|---|
| `PATCH` | `/account` | ✅ | Update display name |
| `POST` | `/account/password` | ✅ | Change password, or set a first one on a Google/GitHub account (signs out other devices) |
| `GET` | `/account/export` | ✅ | Download everything as JSON |
| `DELETE` | `/account` | ✅ | Delete the account and all data (password; or username plus a recent sign-in for passwordless accounts) |

### Health
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | — | Liveness |
| `GET` | `/health/ready` | — | Readiness of MongoDB, Qdrant, Redis, embeddings and LLM |
| `GET` | `/health/features` | — | Feature flags (AI availability, `maxUploadMb`, enabled `oauth` providers, `email`) |

Errors always have the shape `{ statusCode, message, errors?, requestId }`. Sensitive routes are rate-limited (for example sign-in and sign-up: 10/min, account deletion: 3/min per IP).

---

## Testing & CI

```bash
# Backend
cd super-brain-be
npm run typecheck && npm run lint:check && npm test

# Frontend
cd super-brain-fe
npm run typecheck && npm run lint && npm run build

# End-to-end (needs the full stack running: API + `npm run dev`)
cd super-brain-fe
npx playwright install chromium         # once; or set PW_CHANNEL=chrome to use installed Chrome
npm run test:e2e

# Include the email flows: start the API with MAIL_OUTBOX_DIR=/some/dir, then
E2E_MAIL_OUTBOX=/some/dir npm run test:e2e
```

The end-to-end suite signs up throwaway accounts and deletes them afterwards. It covers capture, upload, live updates, size limits, undo delete, account switching, wrong-password messages, email confirmation and password reset (following the real emailed links), the Google/GitHub sign-in UI, and a guard against refetch loops.

GitHub Actions (`.github/workflows/ci.yml`) runs typecheck, lint, tests and a production build for both apps on every push to `main` and on pull requests.
