import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config.js';
import { computeScorecard, getMaxReplayBalls, type BallEvent } from './cricket.js';
import type { KrikbuzzDB } from './db.js';
import type { MatchPubSub, PubSubMessage } from './pubsub.js';

// Slow-client backpressure thresholds (prevents 1 stalled 2G socket from exhausting server RAM)
const SOFT_BUFFER_LIMIT_BYTES = 256 * 1024; // 256 KB: drop non-critical chat/commentary frames
const HARD_BUFFER_LIMIT_BYTES = 1024 * 1024; // 1 MB: terminate so client reconnects via ?since=<seq>

interface TrackedSocket extends WebSocket {
  isAlive?: boolean;
  matchId?: string;
  replaying?: boolean;
  lastSentSeq?: number;
  queuedLive?: Array<{ frame: string; type: string; seq?: number }>;
}

/**
 * High-fan-out WebSocket hub designed for 15k-100k concurrent viewers across replicas:
 * - Single EventEmitter subscription per match (O(1) listeners instead of O(N))
 * - Single JSON.stringify() per broadcast event (serialized once, fanned out to all sockets)
 * - In-memory hot ball ring buffer for sub-ms reconnect replays without hitting SQLite/Postgres
 * - Backpressure guards so slow/dead mobile sockets never stall broadcast or leak RAM
 */
export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly matchClients = new Map<string, Set<TrackedSocket>>();
  private readonly matchSubscriptions = new Map<string, () => void>();
  private readonly hotBallCache = new Map<string, { maxBalls: number; balls: BallEvent[] }>();
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly presenceTimer: NodeJS.Timeout;

  constructor(
    httpServer: HttpServer,
    private readonly db: KrikbuzzDB,
    private readonly pubsub: MatchPubSub
  ) {
    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws',
      perMessageDeflate: false, // Disable per-socket zlib contexts to save massive RAM at 15k+ sockets
    });

    this.wss.on('connection', (socket: TrackedSocket, req) => {
      this.handleConnection(socket, req.url || '/ws');
    });

    // Keep-alive heartbeat to prune dead mobile connections
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.wss.clients) {
        const ts = client as TrackedSocket;
        if (ts.isAlive === false) {
          ts.terminate();
          continue;
        }
        ts.isAlive = false;
        ts.ping();
      }
    }, 25_000);
    this.heartbeatTimer.unref();

    // Report active viewer counts to Redis every 15s for cross-instance presence awareness
    this.presenceTimer = setInterval(() => {
      for (const [matchId, clients] of this.matchClients.entries()) {
        this.pubsub.reportPresence(matchId, clients.size);
      }
    }, 15_000);
    this.presenceTimer.unref();
  }

  getClientCount(matchId?: string): number {
    if (matchId) return this.matchClients.get(matchId)?.size || 0;
    return this.wss.clients.size;
  }

  private safeSendRaw(socket: TrackedSocket, frame: string, isCritical: boolean): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > HARD_BUFFER_LIMIT_BYTES) {
      socket.terminate();
      return;
    }
    if (!isCritical && socket.bufferedAmount > SOFT_BUFFER_LIMIT_BYTES) {
      return; // Skip stale chat/commentary on congested links; client keeps live score
    }
    socket.send(frame);
  }

  private safeSend(socket: TrackedSocket, payload: Record<string, unknown>, isCritical = true): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    this.safeSendRaw(socket, JSON.stringify(payload), isCritical);
  }

  private ensureHotCache(matchId: string, maxOvers: number): { maxBalls: number; balls: BallEvent[] } {
    let entry = this.hotBallCache.get(matchId);
    if (!entry) {
      const maxBalls = getMaxReplayBalls(maxOvers);
      const match = this.db.getMatch(matchId);
      const startSeq = match ? Math.max(0, match.last_seq - maxBalls) : 0;
      const seeded = this.db.getBallsSince(matchId, startSeq, maxBalls);
      entry = { maxBalls, balls: seeded };
      this.hotBallCache.set(matchId, entry);
    }
    return entry;
  }

  private updateHotCache(matchId: string, msg: PubSubMessage): void {
    const entry = this.hotBallCache.get(matchId);
    if (!entry) return;

    if (msg.type === 'ball' && typeof msg.seq === 'number') {
      const { _origin, scorecard, ...ballFields } = msg;
      const last = entry.balls[entry.balls.length - 1];
      if (!last || msg.seq > last.seq) {
        entry.balls.push(ballFields as unknown as BallEvent);
        if (entry.balls.length > entry.maxBalls) {
          entry.balls.splice(0, entry.balls.length - entry.maxBalls);
        }
      }
      return;
    }

    if (msg.type === 'commentary' && typeof msg.seq === 'number') {
      const target = entry.balls.find((b) => b.seq === msg.seq);
      if (target) {
        target.commentary = String(msg.commentary || '');
        target.commentarySource = (msg.commentarySource as BallEvent['commentarySource']) || 'grounded-fallback';
      }
    }
  }

  private ensureMatchSubscription(matchId: string): void {
    if (this.matchSubscriptions.has(matchId)) return;

    const unsubscribe = this.pubsub.subscribe(matchId, (msg) => {
      this.updateHotCache(matchId, msg);

      const clients = this.matchClients.get(matchId);
      if (!clients || clients.size === 0) return;

      // Serialize ONCE for all connected clients of this match!
      const { _origin, ...clean } = msg;
      const frame = JSON.stringify(clean);
      const msgType = String(msg.type || '');
      const seq = typeof msg.seq === 'number' ? msg.seq : undefined;
      const isCritical = msgType === 'ball' || msgType === 'match_reset' || msgType === 'innings_summary';

      for (const client of clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        if (client.replaying) {
          client.queuedLive?.push({ frame, type: msgType, seq });
          continue;
        }
        if (msgType === 'ball' && seq !== undefined) {
          if (seq <= (client.lastSentSeq ?? -1)) continue; // Dedupe already-replayed ball
          client.lastSentSeq = seq;
        }
        this.safeSendRaw(client, frame, isCritical);
      }
    });

    this.matchSubscriptions.set(matchId, unsubscribe);
  }

  private cleanupMatchIfEmpty(matchId: string): void {
    const set = this.matchClients.get(matchId);
    if (set && set.size === 0) {
      this.matchClients.delete(matchId);
      const unsub = this.matchSubscriptions.get(matchId);
      if (unsub) {
        unsub();
        this.matchSubscriptions.delete(matchId);
      }
    }
  }

  private handleConnection(socket: TrackedSocket, rawUrl: string): void {
    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });

    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const matchId = (parsedUrl.searchParams.get('matchId') || 'demo').trim();
    const sinceParam = parsedUrl.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam.trim() !== '';
    const parsedSince = hasSince ? Number(sinceParam) : NaN;
    const sinceSeq = Number.isInteger(parsedSince) && parsedSince >= 0 ? parsedSince : null;

    const match = this.db.getMatch(matchId);
    if (!match) {
      this.safeSend(socket, { type: 'error', error: `Match '${matchId}' not found.` });
      socket.close(1008, 'Match not found');
      return;
    }

    socket.matchId = matchId;
    socket.replaying = true;
    socket.lastSentSeq = sinceSeq ?? -1;
    socket.queuedLive = [];

    if (!this.matchClients.has(matchId)) {
      this.matchClients.set(matchId, new Set());
    }
    this.ensureHotCache(matchId, match.max_overs);
    this.ensureMatchSubscription(matchId);
    this.matchClients.get(matchId)!.add(socket);

    // Handle lightweight client messages (ping/rtt check)
    socket.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; clientTs?: number };
        if (msg.type === 'ping') {
          this.safeSend(socket, { type: 'pong', clientTs: msg.clientTs, serverTs: Date.now() }, false);
        }
      } catch {
        // ignore invalid client frames
      }
    });

    const onDisconnect = () => {
      const set = this.matchClients.get(matchId);
      if (set) {
        set.delete(socket);
      }
      this.cleanupMatchIfEmpty(matchId);
    };
    socket.on('close', onDisconnect);
    socket.on('error', onDisconnect);

    // Send hello snapshot with current scorecard & match context
    const latestMatch = this.db.getMatch(matchId)!;
    const cycleBalls = this.db.getBallsForCycle(matchId, latestMatch.cycle);
    const scorecard = computeScorecard(
      latestMatch.id,
      latestMatch.cycle,
      cycleBalls,
      latestMatch.meta,
      latestMatch.last_seq,
      latestMatch.status === 'upcoming' ? 'upcoming' : undefined
    );

    const maxReplayBalls = getMaxReplayBalls(latestMatch.max_overs);
    const minReplaySeq = Math.max(0, latestMatch.last_seq - maxReplayBalls);
    const replayTruncated = sinceSeq !== null && sinceSeq < minReplaySeq;
    const effectiveSince = sinceSeq !== null ? Math.max(sinceSeq, minReplaySeq) : null;

    this.safeSend(socket, {
      type: 'hello',
      matchId,
      instanceId: config.instanceId,
      pubsubMode: this.pubsub.mode,
      cycle: latestMatch.cycle,
      lastSeq: latestMatch.last_seq,
      replayingFrom: effectiveSince,
      replayTruncated,
      maxReplayBalls,
      scorecard,
      recentBalls: sinceSeq === null ? cycleBalls.slice(-30) : undefined,
      summaries: this.db.getInningsSummaries(matchId, latestMatch.cycle),
      chat: this.db.getRecentChat(matchId, 40),
      leaderboard: this.db.getLeaderboard(matchId),
      viewerCount: this.getClientCount(matchId),
    });

    // M3: Replay missed balls from RAM hot ring buffer (fallback to DB only on cache miss)
    if (effectiveSince !== null) {
      const cache = this.ensureHotCache(matchId, latestMatch.max_overs);
      const oldestCachedSeq = cache.balls.length > 0 ? cache.balls[0].seq : Infinity;
      const newestCachedSeq = cache.balls.length > 0 ? cache.balls[cache.balls.length - 1].seq : -1;
      const canServeFromRAM =
        cache.balls.length > 0 &&
        effectiveSince >= oldestCachedSeq - 1 &&
        newestCachedSeq >= latestMatch.last_seq;

      if (canServeFromRAM) {
        for (const ball of cache.balls) {
          if (ball.seq <= effectiveSince) continue;
          if (socket.readyState !== WebSocket.OPEN) break;
          this.safeSend(socket, { type: 'ball', ...ball, replayed: true }, true);
          socket.lastSentSeq = ball.seq;
        }
      } else {
        let cursor = effectiveSince;
        let sentReplayed = 0;
        while (socket.readyState === WebSocket.OPEN && sentReplayed < maxReplayBalls) {
          const remaining = maxReplayBalls - sentReplayed;
          const batchSize = Math.min(500, remaining);
          const chunk = this.db.getBallsSince(matchId, cursor, batchSize);
          if (chunk.length === 0) break;
          for (const ball of chunk) {
            this.safeSend(socket, { type: 'ball', ...ball, replayed: true }, true);
            socket.lastSentSeq = ball.seq;
            cursor = ball.seq;
            sentReplayed += 1;
          }
          if (chunk.length < batchSize) break;
        }
      }
    } else {
      // Fresh client receives live balls strictly after current last_seq
      socket.lastSentSeq = latestMatch.last_seq;
    }

    // Drain any live events buffered during replay (deduped by seq!)
    const queue = socket.queuedLive;
    socket.queuedLive = [];
    for (const item of queue) {
      if (socket.readyState !== WebSocket.OPEN) break;
      if (item.type === 'ball' && item.seq !== undefined) {
        if (item.seq <= (socket.lastSentSeq ?? -1)) continue;
        socket.lastSentSeq = item.seq;
      }
      this.safeSendRaw(
        socket,
        item.frame,
        item.type === 'ball' || item.type === 'match_reset' || item.type === 'innings_summary'
      );
    }

    socket.replaying = false;
  }

  close(): void {
    clearInterval(this.heartbeatTimer);
    clearInterval(this.presenceTimer);
    for (const unsub of this.matchSubscriptions.values()) unsub();
    this.matchSubscriptions.clear();
    for (const client of this.wss.clients) {
      client.close(1001, 'Server shutting down');
    }
    this.wss.close();
  }
}
