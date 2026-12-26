# Krikbuzz Live — Architecture

This document describes the system topology, real-time delivery & replay protocol, persistent data model, AI grounding pipeline, and engineering trade-offs behind **Krikbuzz Live**.

For setup, `.env.example` variables, test logins, API contract, feature status, and the AI usage log, see [README.md](./README.md).

---

## 1. High-Level System Diagram

```mermaid
flowchart TB
  subgraph Clients["Clients (Mobile-First PWA)"]
    Web["React 19 + Vite + Tailwind v4<br/>(Scoreboard, Feed, Predict, Chat, Ask, Admin)"]
    SW["Service Worker (sw.js)<br/>Offline shell + scorecard cache"]
    Voice["Web Speech API<br/>Voice Ask & Wicket Notifications"]
    Web --- SW
    Web --- Voice
  end

  subgraph Edge["Edge / Load Balancer"]
    LB["Render HTTPS/WSS Terminator<br/>or Nginx (nginx.conf · least_conn)"]
  end

  subgraph Cluster["Node.js 24 Backend Instances"]
    Sim["Ball Simulator Worker (1 active)<br/>demo match · 2.5s interval · monotonic seq"]
    API["Express 5 REST API<br/>Auth · Matches · Predictions · Chat · Ask · Simulate"]
    WSHub["WebSocket Hub (/ws)<br/>Single JSON stringify · Hot RAM ring buffer<br/>Backpressure guards · O(1) match listener"]
    RL["HybridRateLimiter<br/>Chat 5/10s · Ask 20/60s"]
    AI["AI Layer (server/src/ai.ts)<br/>Gemini 2.5 Flash -> Groq -> Grounded Local<br/>thinkingBudget: 0 · 2/over · viewer-gated"]
  end

  subgraph Shared["Shared / Persistent Infrastructure"]
    Redis[("Redis 7 (optional)<br/>Pub/Sub krikbuzz:match:*<br/>Rate Limit ZSETs<br/>Presence TTL keys")]
    SQLite[("Local SQLite (node:sqlite WAL)<br/>Fast synchronous hot store<br/>Format-aware pruning (~2-3 MB)")]
    Turso[("Turso Cloud SQLite (optional)<br/>Write-through FIFO sync<br/>Startup hydration")]
    LLM["External LLM APIs<br/>Gemini 2.5 Flash / Groq"]
  end

  Web <-->|"HTTPS /api/* + WSS /ws"| LB
  LB <--> API
  LB <--> WSHub

  Sim -->|"insertBall + scorecard"| SQLite
  Sim -->|"publish ball / scored / summary"| Redis
  Sim -->|"async non-blocking"| AI

  API --> RL
  RL -.->|"when REDIS_URL set"| Redis
  API --> SQLite
  API --> AI
  API -->|"chat / ball events"| Redis

  Redis <-->|"fan-out across replicas"| WSHub
  SQLite -->|"write-through FIFO mirror"| Turso
  Turso -.->|"hydrate on boot"| SQLite
  AI -.->|"HTTPS (only when viewers > 0)"| LLM
```

---

## 2. Reconnect Replay Flow (Zero Gaps, Zero Duplicates)

Every delivery receives a strictly monotonically increasing integer `seq` stored in `matches.last_seq` (never reset even when `demo` finishes and starts a new `cycle`).

```mermaid
sequenceDiagram
  participant C as WebSocket Client
  participant WS as MatchWebSocketHub
  participant Cache as Hot RAM Ring Buffer
  participant DB as SQLite / Turso

  C->>WS: Connect /ws?matchId=demo&since=42
  WS->>WS: Set replaying = true, queuedLive = []
  WS->>C: { type: "hello", lastSeq, replayingFrom, replayTruncated, scorecard, chat, leaderboard }
  Note over WS,DB: Any live balls bowled now are buffered in queuedLive
  WS->>Cache: Check if seq > 42 is covered in RAM
  alt Cache hit (common case, < 1ms)
    Cache-->>WS: Balls [43..N]
  else Cache miss (fallback)
    WS->>DB: SELECT * FROM balls WHERE match_id=? AND seq>? ORDER BY seq ASC
    DB-->>WS: Balls [43..N]
  end
  WS->>C: Stream { type: "ball", seq: 43..N, replayed: true }
  WS->>WS: Drain queuedLive, skipping any ball where seq <= lastSentSeq
  WS->>WS: Set replaying = false (switch to direct pre-serialized live fan-out)
  WS->>C: Live { type: "ball", seq: N+1 }
```

- **Replay cap (format-aware):** `getMaxReplayBalls(maxOvers) = clamp(round(maxOvers * 15), 60, 1000)` → **`300` balls** for T20 (full 2-innings match + extras) and **`750` balls** for ODI. Clients disconnecting far longer receive `replayTruncated: true` on `hello`, preventing `?since=0` replay storms from blocking the event loop.
- **Client jitter:** `useMatchSocket.ts` applies exponential backoff with `±30%` random jitter to avoid synchronized reconnect storms.

---

## 3. Data Model

### Entity-Relationship Diagram

```mermaid
erDiagram
  users ||--o{ predictions : "submits"
  matches ||--o{ balls : "contains"
  matches ||--o{ predictions : "scopes"
  matches ||--o{ chat_messages : "hosts"
  matches ||--o{ innings_summaries : "summarizes"

  users {
    TEXT id PK
    TEXT email UK
    TEXT name
    TEXT password_hash
    TEXT role "fan | admin"
    TEXT auth_provider "local | google"
    TEXT avatar_url
    INTEGER created_at
  }

  matches {
    TEXT id PK
    TEXT title
    TEXT team_a
    TEXT team_a_short
    TEXT team_b
    TEXT team_b_short
    TEXT format
    INTEGER max_overs
    TEXT venue
    TEXT status "live | innings_break | completed | upcoming"
    INTEGER cycle
    INTEGER last_seq
    TEXT meta_json
    INTEGER updated_at
  }

  balls {
    INTEGER id PK
    TEXT match_id FK
    INTEGER seq "UNIQUE(match_id, seq)"
    INTEGER cycle
    INTEGER innings
    INTEGER over_num
    INTEGER ball_in_over
    INTEGER legal_ball
    TEXT striker
    TEXT non_striker
    TEXT bowler
    INTEGER runs_bat
    INTEGER runs_extras
    TEXT extra_type
    INTEGER runs_total
    INTEGER wicket
    TEXT wicket_type
    TEXT dismissed_batter
    TEXT commentary
    TEXT commentary_source
    INTEGER ts
  }

  predictions {
    INTEGER id PK
    TEXT match_id FK
    INTEGER cycle
    TEXT user_id FK
    INTEGER innings
    INTEGER over_num
    TEXT bucket "0-5 | 6-10 | 11+"
    TEXT status "pending | scored"
    INTEGER actual_runs
    TEXT actual_bucket
    INTEGER points "0 | 3 | 10"
    INTEGER created_at
    INTEGER scored_at
  }

  chat_messages {
    INTEGER id PK
    TEXT match_id FK
    TEXT user_id
    TEXT user_name
    TEXT user_role
    TEXT text
    INTEGER ts
  }

  innings_summaries {
    INTEGER id PK
    TEXT match_id FK
    INTEGER cycle
    INTEGER innings
    TEXT summary_text
    TEXT highlights_json
    TEXT source
    INTEGER ts
  }
```

### Constraints, Indexes & Retention Policy

| Table | Key Constraints & Indexes | Retention Policy (50+ Day Safety) |
| --- | --- | --- |
| `users` | `email UNIQUE`, `CHECK (role IN ('fan','admin'))` | **Never pruned** |
| `matches` | `id PRIMARY KEY` (`demo` always seeded) | **Never pruned** (`last_seq` monotonically increases forever) |
| `balls` | `UNIQUE(match_id, seq)`, `idx_balls_match_seq(match_id, seq)`, `idx_balls_match_cycle(match_id, cycle, innings, over_num)` | Pruned on `startNewCycle()` to last `keepCycles` (**`10` T20 / `4` ODI**) ≈ `2–3 MB` |
| `predictions` | `UNIQUE(match_id, cycle, user_id, innings, over_num)` (**enforces 1 prediction/fan/over**), `CHECK (bucket IN ('0-5','6-10','11+'))`, `idx_predictions_lookup`, `idx_predictions_user` | **Never pruned** (preserves leaderboard forever) |
| `chat_messages` | `idx_chat_match_ts(match_id, ts)` | Capped at latest **`2,000` messages** per match |
| `innings_summaries` | `UNIQUE(match_id, cycle, innings)` | Pruned alongside `balls` beyond `keepCycles` |

---

## 4. Key Architectural Decisions & Trade-offs

| Decision | Why We Chose It | Trade-off / Future Migration |
| --- | --- | --- |
| **Local `node:sqlite` (WAL) + optional Turso Cloud write-through** | Zero external DB setup locally; microsecond synchronous reads keep WS replay & simulator ordering race-free; Turso keeps data permanent on ephemeral Render Free Tier without rewriting the sync DB API. | Single-writer semantics and boot-time hydration make it ideal for 1 active server. For **multi-host production with multiple writers**, replace `db.ts` with managed **PostgreSQL** (+ read replicas). |
| **Async non-blocking commentary + viewer-gated 2/over LLM + `thinkingBudget: 0`** | Keeps ball broadcast sub-20ms; eliminates idle token burn (`0` calls with `0` viewers); cuts Gemini 2.5 output tokens by ~97% while keeping Ask & Moderation live. | Routine balls and idle periods use deterministic grounded templates (`Verified Feed`) instead of LLM prose. Configurable via `LLM_COMMENTARY_MODE=per-over\|events\|all\|off`. |
| **Strict numeric grounding verifier + deterministic fallback** | Prevents hallucinated cricket stats: every number in an LLM reply must exist in `allowedNumbers` built from the authoritative scorecard; out-of-scope questions are refused immediately. | Slightly stricter wording and occasional fallback to templates if an LLM paraphrases a rounded ratio creatively. |
| **Single JSON serialization + hot RAM ring buffer + backpressure** | Serializes each broadcast frame once per match (instead of per client) and serves reconnect replays from RAM without touching disk; drops stale chat/commentary on congested (`> 256 KB`) sockets and terminates stalled (`> 1 MB`) sockets. | Uses modest extra RAM per active match for the ring buffer (~300–750 balls). Disables `perMessageDeflate` to save per-socket zlib memory at high concurrency. |
| **Format-aware retention & capped replay** | Dynamically sizes history and replay caps to real match lengths (`T20 = 300`, `ODI = 750`) rather than arbitrary constants. | Clients offline for longer than 1 full match see `replayTruncated: true` and jump to the latest full match snapshot. |
| **`HybridRateLimiter` (Redis ZSET ↔ memory)** | Enforces global `5/10s` chat and `20/60s` Ask limits across replicas when `REDIS_URL` is set, with zero-config local fallback. | In-memory fallback is per-process when Redis is absent; Redis failure degrades gracefully to local limits. |
| **Signed HS256 JWT + OAuth CSRF `state`** | Stateless Bearer auth with zero session table lookups; `scrypt` + `timingSafeEqual`; Google OAuth verifies email and blocks silent takeover of admin accounts. | No server-side JWT revocation list (mitigated by verifying user existence in DB on each authenticated request and 7-day expiry). |

---

## 5. What Breaks First at 100,000 Fans (Scaling Plan)

1. **Single-node OS file descriptors & RAM:** One Node process cannot hold 100k open TCP sockets comfortably.
   - *Solution:* Deploy stateless WS gateways behind Nginx/Envoy (`least_conn`, `nofile 65535`) — template ready in [nginx.conf](./nginx.conf) and [docker-compose.scale.yml](./docker-compose.scale.yml) — connected via Redis Pub/Sub.
2. **SQLite single-writer lock & multi-host persistence:** Sharing SQLite across separate VMs is unsafe.
   - *Solution:* Swap `server/src/db.ts` to managed **PostgreSQL** with read replicas; keep recent balls in **Redis** so reconnect replays never hit the DB.
3. **Chat broadcast amplification:** `100 msgs/s × 100k fans = 10M frames/s`.
   - *Solution:* Shard fan chat into rooms (e.g., 5,000 fans/room) or batch-coalesce chat frames every `200–300ms` while keeping ball events unbatched.
4. **LLM traffic spikes on Ask the Match:** Simultaneous identical questions can exhaust API RPM limits.
   - *Solution:* Share the existing per-ball Ask cache in **Redis** (currently in-memory LRU per instance) plus the global `HybridRateLimiter`.
