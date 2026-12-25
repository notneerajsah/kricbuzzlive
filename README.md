# 🏏 Krikbuzz Live

A real-time, mobile-first cricket match centre with **sub-second WebSocket fan-out**, **gapless reconnect replay**, **over-by-over predictions & live leaderboard**, **rate-limited AI-moderated fan chat**, **grounded AI commentary & "Ask the Match"**, **PWA offline scorecard**, **wicket push notifications**, and **voice Q&A**.

---

## Quick Start (Zero External Dependencies)

Requires **Node.js 22+** (uses built-in `node:sqlite` for persistent ACID storage with WAL mode — works out of the box without installing Postgres or Redis).

```bash
npm install
npm run build
npm start
```

Open **http://localhost:3000** — the always-live `demo` match (IND vs AUS T20I) is immediately running at **1 ball every 2.5 seconds**, looping forever with strictly monotonically increasing `seq`.

### Default Admin Account (Server-side Role Enforcement)
- **Email:** `admin@krikbuzz.live`
- **Password:** `Admin@12345`
- Override via `ADMIN_EMAIL` / `ADMIN_PASSWORD` environment variables.
- Public signup **always** assigns `role: "fan"` (cannot self-escalate to admin).

### Optional: Real LLM Provider & Multi-Instance Redis
Copy `.env.example` to `.env`:
- **LLM (`GEMINI_API_KEY` | `GROQ_API_KEY` | `OPENROUTER_API_KEY` | `OPENAI_API_KEY`)**: Auto-detected for live commentary, Q&A, chat moderation, and innings summaries. **Without a key**, Krikbuzz runs its deterministic, strictly grounded commentary, Q&A, moderation, and innings summary engines so every guardrail works reliably offline.
- **Redis Pub/Sub (`REDIS_URL`)**: Run 2+ instances sharing match events via `krikbuzz:match:*` (see `docker-compose.yml`).

---

## Required API & WebSocket Contract

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", instanceId, pubsubMode, llmProvider, wsClients, simulatorRunning }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (always `role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/auth/me` | Bearer | Restore current authenticated user |
| `GET /api/matches` | Public | List matches with live scorecards (`demo` always live) |
| `GET /api/matches/:id` | Public | Match details, full scorecard, and innings summaries |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ "balls": [...] }` every ball with `seq > since` in ascending order |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams `{ "type": "ball", "seq": ... }` in order; replays all missed balls before live ones |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` where `bucket ∈ {"0-5","6-10","11+"}` (locked once over starts, unique per fan/over) |
| `GET /api/matches/:id/leaderboard` | Public | Live leaderboard (`10` exact, `3` adjacent, `0` opposite) |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` · Rate limit: **5 msgs / 10s** (`429`) · AI moderation blocks abuse (`422`) |
| `POST /api/matches/:id/ask` | Optional | `{ question }` → `{ answer, grounded, refused, citations, provider }` |
| `POST /api/matches/:id/simulate` | **Admin** | Trigger ball delivery (`{ outcome, count }`), `start`, `stop`, or `reset` |

---

## Tests & Benchmarks

```bash
npm run build
npm run test:unit      # Cricket scoring, extras, predictions, rate limiter, grounding, moderation
npm run test:contract  # Full API + auth + WS replay + prediction locking/scoring + chat 422/429 + ask guardrails
npm run test:load      # 50 concurrent WebSocket clients SLA test (<1s fan-out) + reconnect replay
```

---

## Architecture & Walkthrough Notes

### 1. How a reconnecting fan gets missed balls (Zero Gaps, Zero Duplicates)
Every delivery for a match is persisted atomically in SQLite with a strictly monotonically increasing `seq` (even when `demo` finishes and loops to a new match `cycle`).
When a client reconnects to `/ws?matchId=demo&since=N`:
1. **Subscribe first** in `replaying = true` mode, buffering incoming live PubSub events into `queuedLive`.
2. Send `hello` snapshot with the latest scorecard.
3. Query `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` in chunks and stream every missed ball with `replayed: true`.
4. **Drain `queuedLive`**, deduplicating any ball where `seq <= lastSentSeq`.
5. Flip `replaying = false` and switch to direct live fan-out.

This guarantees mathematical ordering (`seq` strictly increasing), zero missed balls, and zero duplicate deliveries even if a ball is bowled mid-replay.

### 2. How we stop the AI from inventing stats
- **Single source of truth**: Before every `/ask` call, `buildFactSheet()` computes an authoritative JSON snapshot directly from stored deliveries (exact batters, bowlers, overs, run rate, extras, boundaries, fall of wickets, biggest over) plus an `allowedNumbers` set.
- **Explicit refusal**: Out-of-scope questions (weather, betting odds, career stats, players not in the match, trivia) are refused without guessing.
- **Numeric grounding verifier**: When an external LLM answers, every numeric literal in its output is checked against `allowedNumbers`. Any invented number automatically triggers fallback to the deterministic fact-sheet answer engine.
- **Non-blocking commentary**: Ball deliveries broadcast immediately over WebSocket; AI commentary runs asynchronously afterward and patches the feed with `{ type: "commentary", seq, commentary }`.

### 3. What breaks first at 100,000 concurrent fans (and how to scale)
1. **Single-node OS sockets & JSON serialization overhead**: One Node.js process hits memory/CPU limits serializing the same JSON 100k times per ball.
   - *Fix*: Pre-serialize each ball frame once (`const frame = JSON.stringify(msg)`), put Nginx/Envoy in front of **10–20 stateless WS gateway pods** behind sticky/round-robin L4 load balancing, and fan out via **Redis Pub/Sub** (already implemented in `server/src/pubsub.ts`).
2. **SQLite single-writer lock & replay storms**: After a network blip, 100k fans reconnecting at once with `?since=seq` will hammer the DB.
   - *Fix*: Migrate storage to **PostgreSQL** (read replicas for `/balls?since=`) + **Redis Streams / Sorted Set ring buffer** holding the last 500 balls in RAM so 99.9% of reconnect replays never touch Postgres, plus client-side jittered exponential backoff.
3. **In-memory chat rate limiter**: Currently per-instance.
   - *Fix*: Move sliding-window limiter to Redis (`ZSET` / Lua atomic script) so the 5 msgs / 10s rule holds globally across all pods.
4. **Broadcast amplification for chat**: 1,000 chat messages/sec × 100k fans = 100M frames/sec.
   - *Fix*: Shard chat rooms by match/region or batch-coalesce chat frames every 200ms while keeping ball deliveries unbatched.

---

## Features Checklist
- **Mandatory**: M1 Auth & Roles · M2 Sequenced Live Feed & Accurate Scorecard · M3 Sub-second WS Fan-out & Replay · M4 Predictions (`0-5`/`6-10`/`11+`), Locking, 10/3/0 Scoring & Leaderboard · M5 Realtime Chat, 5/10s Rate Limit & AI Moderation (422) · M6 Non-blocking Commentary & Grounded "Ask the Match" · M7 Mobile-first Responsive UI, States & A11y
- **Good to Have**: G1 Redis Pub/Sub Multi-Instance Scaling (`docker-compose.yml`) · G2 AI Innings Summary with 3 Highlights
- **Bonus**: PWA Offline Scorecard (`sw.js` + `localStorage` fallback) · Wicket Push Notifications & Sound Cues · Voice "Ask the Match" (Web Speech API + Read-aloud)
