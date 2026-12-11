# 🚀 SuperBrain Backend (NestJS)

The SuperBrain API. It stores content, runs the ingestion pipeline (extract → enrich → chunk → embed → index), serves hybrid search and streamed RAG answers, and pushes live updates to the web app.

See the [root README](../README.md) for the full API reference and environment variables.

## 🏗 Modules

| Module | Responsibility |
|---|---|
| **AuthModule** | Sign-up and sign-in, httpOnly cookie sessions (JWT), revoke all sessions, Google/GitHub sign-in (`auth/oauth`) |
| **ContentModule** | Items: CRUD, uploads (magic-byte checked), stats, resurfacing |
| **IngestionModule** | BullMQ worker: extraction, Gemini enrichment, chunking, embedding, indexing |
| **QueueModule** | Queue producer (`enqueueIngest`, pending-job lookups) |
| **SearchModule** | Hybrid search (vector + keyword, rank-fused), related items, Ask over SSE, threads |
| **EventsModule** | Per-user live updates: Redis pub/sub fan-out to `GET /events` (SSE) |
| **AiModule** | Gemini client (with backoff) and local embeddings (`Xenova/all-MiniLM-L6-v2`, 384d) |
| **VectorModule** | Qdrant operations, always scoped by user |
| **StorageModule** | Per-user file storage |
| **ShareModule** | Public page toggle, link rotation, public read |
| **AccountModule** | Profile, password, JSON export, delete everything |
| **HealthModule** | Liveness, readiness and feature flags |
| **MaintenanceModule** | Run-once migrations, stuck-processing sweeper |

## 👷 Background processing

Saving returns immediately with `status: "processing"`; the `IngestionProcessor` (concurrency 2) does the rest:

1. **Extract**: fetch and parse links (Cheerio, SSRF-guarded), PDFs, YouTube transcripts, or read images with Gemini.
2. **Publish early**: title, preview and metadata are written straight away so the UI fills in quickly.
3. **Enrich** (optional): Gemini title, summary, key points and tags. Failures are non-fatal.
4. **Index**: chunk, embed locally, and replace the item's vectors in Qdrant, then mark the item `ready`.

Reliability:
- **Retries**: up to 3 attempts with exponential backoff and 50% jitter (about 10s, then 20s). Permanent errors such as unreadable content or unsafe URLs fail immediately with a human-readable message.
- **Stuck-processing sweeper**: every 5 minutes, items still `processing` after 15 minutes with no pending queue job are marked `failed` ("Processing stopped unexpectedly. Try again."). If Redis can't be checked, the sweep is skipped, so healthy items are never failed by mistake.
- **Live updates**: every content write (create, edit, delete, and each pipeline step) publishes `{ id, status?, deleted? }` to the owner's open tabs. Events carry ids only; clients refetch through the authenticated API. Streams send a heartbeat every 25s, reconnect every 30 minutes to re-check the session, and are capped at 10 per user.

## 🔒 HTTP behaviour

- **Caching**: every response defaults to `Cache-Control: private, no-store`. The file download and SSE routes set their own headers.
- **Request ids**: an incoming `x-request-id` (8–64 safe characters) is kept, otherwise one is generated. It is echoed in the response header, in error bodies (`requestId`), and in 5xx logs.
- **Errors**: always `{ statusCode, message, errors?, requestId }`. Internals never leak.
- **Protections**: Helmet, CORS limited to `ALLOWED_ORIGINS`, an Origin check on state-changing requests, and per-route rate limits.
- **Graceful shutdown**: open SSE streams are ended on shutdown, so restarts and deploys never hang on connected clients.

## ✉️ Email: verification & password reset

| File | Role |
|---|---|
| `src/mail/` | `MailService`: SMTP via nodemailer. Development logs emails (plus an optional `MAIL_OUTBOX_DIR`); production without SMTP reports email as unavailable. Escaped HTML and plain-text templates. |
| `src/auth/tokens/` | One-time tokens: stored as SHA-256 hashes, single use (atomic `findOneAndDelete`), expired by a TTL index, and bound to the address they were sent to |
| `src/auth/recovery.service.ts` | Sending confirmation and reset links (token in the URL fragment), per-account limits (1/min, 3/hour), resets (sign out everywhere, mark the email confirmed), password-changed notices |

"Forgot password" responds before doing any work, so neither the response nor its timing reveals whether an account exists.

## 🔑 Sign in with Google / GitHub

Code lives in `src/auth/oauth/`.
- `oauth.providers.ts`: the protocol (PKCE, ID-token claim checks, GitHub email selection) as small, pure, unit-tested functions.
- `oauth.service.ts`: signed state handling and the account-resolution policy.
- `oauth.controller.ts`: the start, callback and disconnect routes.

Key rules:
- **Sessions:** session JWTs never carry an audience, while the OAuth state token always does. The session guard rejects any token with an audience, so one can never stand in for the other.
- **Account resolution:**
  1. A known identity signs in its own account.
  2. An existing account with the same email is linked automatically only if `emailVerified` is true (meaning a provider verified it).
  3. Otherwise a new account is created.

  Password accounts connect providers from Settings instead.
- **Passwordless accounts:** `hasPassword` is reported without ever exposing the hash. Sensitive changes require a sign-in within the last 10 minutes (`RECENT_AUTH_SECONDS`).

Setup steps and the full security model are in the [root README](../README.md#sign-in-with-google--github).

## 🔧 Setup

Run MongoDB, Qdrant and Redis from the repository root. Redis is mapped to host port `6380` so it doesn't collide with a local Redis on `6379`:

```bash
docker compose up -d mongodb qdrant redis
```

```bash
cp .env.example .env    # set GEMINI_API_KEY (optional); keep REDIS_HOST=127.0.0.1, REDIS_PORT=6380
npm ci
npm run start:dev       # http://localhost:3000/api/v1
```

When the backend runs inside Docker Compose it connects to `redis:6379` instead (Compose sets this for you).

## 📜 Scripts

| Script | What it does |
|---|---|
| `npm run start:dev` | Watch mode |
| `npm run build` / `npm run start:prod` | Production build and run (`dist/`) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint:check` | ESLint (CI-safe, no autofix) |
| `npm run lint` | ESLint with autofix |
| `npm test` | Jest unit tests |

## 🛠 Tech

TypeScript · NestJS 11 · MongoDB (Mongoose) · Qdrant · BullMQ + Redis (ioredis) · Google Gemini · transformers.js · Zod for configuration and validation
