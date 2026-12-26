# 🏏 Krikbuzz Live

A real-time, mobile-first cricket match centre built with **React 19 + Vite + Tailwind v4**, **Node.js 24 + Express 5 + `ws`**, **SQLite WAL** (with optional **Turso Cloud SQLite** sync), **Redis Pub/Sub**, and **grounded AI** (Google Gemini + Groq fallback + deterministic guardrails).

- **Live Deployment:** https://krikbuzz-live-qkvv.onrender.com
- **Repository:** https://github.com/notneerajsah/kricbuzzlive
- **Architecture Deep Dive:** [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## Setup & Quick Start

Requires **Node.js 22+** (uses built-in `node:sqlite` — zero native builds or external DB required locally).

### 1. Local Setup (Zero External Dependencies)

```bash
git clone https://github.com/notneerajsah/kricbuzzlive.git
cd krikbuzzlive
npm install
npm run build
npm start
```

> **Windows PowerShell tip:** If `npm` fails due to execution policy, use `npm.cmd` (`npm.cmd install`, `npm.cmd run build`, `npm.cmd start`).

Open **http://localhost:3000** — the always-live `demo` match (IND vs AUS T20I) runs automatically at **1 ball every 2.5 seconds**, looping forever with strictly monotonically increasing `seq`.

### 2. Multi-Instance Scaling Setup (G1 — 2 Instances + Redis)

```bash
docker compose up --build -d
```

- `redis` → `localhost:6379` (healthchecked)
- `krikbuzz-1` → **http://localhost:3001** (`pubsub: redis`, `SIMULATOR_AUTO_START=true`)
- `krikbuzz-2` → **http://localhost:3002** (`pubsub: redis`, `SIMULATOR_AUTO_START=false`)

Stop with: `docker compose down`.

### 3. Horizontal Scale Template (Nginx + Redis + 1 Simulator + 4 WS Gateways)

```bash
docker compose -f docker-compose.scale.yml up --build -d
```

### 4. Production Deployment (Render Blueprint)

Included [render.yaml](./render.yaml) builds and serves both the API/WebSocket hub and the built React PWA from a single container using [Dockerfile](./Dockerfile). Set `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` for permanent cloud persistence on Render Free Tier, and `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` + `PUBLIC_URL` for Google Sign-In.

---

## Test Logins

| Role | Email | Password | Permissions |
| --- | --- | --- | --- |
| **Admin** *(local default)* | `admin@krikbuzz.live` | `Admin@12345` | Full access including `POST /api/matches/:id/simulate` & Admin Simulator bar |
| **Fan** | Sign up via UI or `POST /api/auth/signup` | *(user-chosen, min 6 chars)* | Predictions, leaderboard, chat, Ask AI (always assigned `role: "fan"` server-side) |
| **Google OAuth Fan** | Click **Continue with Google** | *(via Google)* | Available when `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` are set; never overrides admin |

> **Security note:** On production deployments, override `ADMIN_PASSWORD` and `JWT_SECRET` in your host's environment variables.

---

## Required API & WebSocket Contract

All required endpoints and names are preserved verbatim:

| Endpoint | Auth | Contract |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", instanceId, database, pubsubMode, llmProvider, llmCommentaryMode, llmCommentaryPerOver, llmBackgroundUsage, wsClients, simulatorRunning }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { "token": "...", "user": { ... } }` (server enforces `role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { "token": "...", "user": { ... } }` (Bearer token auth) |
| `GET /api/auth/me` | Bearer | Restore current authenticated user |
| `GET /api/auth/providers` | Public | List OAuth provider availability (`google`) |
| `GET /api/auth/oauth/google` | Public | Starts Google OAuth 2.0 flow with signed CSRF `state` |
| `GET /api/auth/oauth/google/callback` | Public | Verifies CSRF `state`, exchanges code, upserts fan user, returns JWT via URL fragment |
| `GET /api/matches` | Public | `{ "matches": [...] }` including live `demo` match & scorecard |
| `GET /api/matches/:id` | Public | Match metadata, full scorecard & innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ "balls": [...] }` every ball after `seq`, ordered ascending (default limit: 1 full match — `300` T20 / `750` ODI) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams `{ "type": "ball", "seq": ... }` with strictly increasing integer `seq`; replays missed balls in order before live ones |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` where `bucket` is `"0-5"`, `"6-10"`, or `"11+"` (locked on over start, unique per fan/over) |
| `GET /api/matches/:id/predictions/me` | Bearer | Authenticated user's predictions & scored points for the current cycle |
| `GET /api/matches/:id/leaderboard` | Public | `{ "leaderboard": [...] }` ordered by points DESC (`10` exact, `3` adjacent, `0` opposite) |
| `GET /api/matches/:id/chat?limit=50` | Public | Recent match chat history |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` · Rate limit: **5 messages / 10 seconds** (`429`) · AI moderation blocks abuse (**HTTP `422`**) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ "answer": "...", grounded, refused, citations, provider }` |
| `POST /api/matches/:id/simulate` | **Admin only** | Returns `401` if unauthenticated, `403` for `fan`, `200` for `admin` (`step`, `start`, `stop`, `reset`, `{ outcome, count }`) |

---

## Feature Status

### Mandatory Requirements
| ID | Requirement | Status | Notes |
| --- | --- | --- | --- |
| **M1** | Auth and roles (`fan`, `admin` enforced on server) | ✅ Complete | `scrypt` + timing-safe compare, HS256 JWT, signup ignores client `role`, `/simulate` returns `401`/`403` |
| **M2** | Sequenced live feed & accurate scorecard | ✅ Complete | Monotonic `seq` across looping cycles; overs count legal balls only; wides, no-balls, byes, leg-byes & run outs scored accurately |
| **M3** | Realtime WS fan-out (< 1s) & reconnect replay | ✅ Complete | Subscribe → replay → dedupe-drain → live; verified **50/50 clients at max 12–20ms** (`SLA < 1000ms`) |
| **M4** | Predictions & live leaderboard | ✅ Complete | DB `UNIQUE` constraint blocks doubles (`409`); locked once over starts (`409`); `10` exact / `3` adjacent / `0` opposite |
| **M5** | Fan chat (realtime, 5/10s rate limit, AI moderation 422) | ✅ Complete | `HybridRateLimiter` (memory / Redis), fast abuse rules + live Gemini moderation (`HTTP 422`) |
| **M6** | AI commentary (non-blocking) & grounded "Ask the match" | ✅ Complete | Async commentary patch after ball broadcast; strict fact-sheet JSON, out-of-scope refusal, numeric grounding verifier |
| **M7** | Product quality (mobile UI, states, keyboard & ARIA) | ✅ Complete | Responsive layout + 5-tab mobile nav, loading/empty/error states, `aria-live` regions, keyboard modal handling, WCAG AA contrast |

### Good to Have
| ID | Feature | Status | Notes |
| --- | --- | --- | --- |
| **G1** | Scale WS across 2 instances with Redis pub/sub | ✅ Live-verified | `docker compose up --build` tested: ball on `:3001` reached WS client on `:3002` in **`16ms`** |
| **G2** | AI innings summary with 3 highlights | ✅ Live-verified | Auto-generated at innings end, persisted, broadcast, and rendered (`LLM VERIFIED` badge with Gemini) |

### Bonus & Production Extras
| Feature | Status | Notes |
| --- | --- | --- |
| **Push notifications for wickets** | ✅ Implemented | Browser `Notification` API toggle + optional Web Audio chime |
| **PWA offline scorecard** | ✅ Implemented | `manifest.webmanifest`, `sw.js`, and `localStorage` cached scorecard banner |
| **Voice "Ask the match"** | ✅ Implemented | Web Speech API mic input + optional `speechSynthesis` read-aloud |
| **Google OAuth 2.0 login** | ✅ Implemented | Signed CSRF state, verified email check, avatar support (Facebook/GitHub removed per request) |
| **Turso Cloud SQLite sync** | ✅ Implemented | Write-through FIFO queue + startup hydration + instant flush on signup/OAuth (keeps accounts permanent on Render Free Tier) |
| **50-day DB & token safeguards** | ✅ Implemented | Format-aware pruning (`10` T20 / `4` ODI cycles), capped replay (`300`/`750`), `thinkingBudget: 0`, viewer-gated `2`/over LLM cap, `200/day` bg cap, `429`/`404` cooldown |
| **15k–100k scale readiness** | ✅ Implemented | Single-serialization WS broadcast, hot RAM replay ring buffer, slow-client backpressure, Redis `HybridRateLimiter`, per-ball Ask cache, reconnect jitter, `nginx.conf`, `docker-compose.scale.yml` *(4-replica cluster config ready, not yet load-tested at 100k)* |

---

## Tests & Benchmarks

```bash
npm run build
npm run test:unit      # 10/10 passed — cricket math, extras, 10/3/0 scoring, rate limiter, grounding, moderation, T20/ODI retention, 2/over gating, Turso sync snapshot
npm run test:contract  # 3/3 passed  — full contract + WS ?since=0 cap (300 balls) + Google OAuth endpoints
npm run test:load      # 50/50 clients received all 5 balls (250 deliveries), avg 7.9–12.3ms, p95 11–18ms, max 12–20ms
```

*(Note: run `npm run test:contract` without live `GEMINI_API_KEY` or inside an offline environment so live LLM latency doesn't stretch the 5 chat requests past the 10-second sliding window.)*
