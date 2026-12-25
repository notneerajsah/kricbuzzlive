import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { config } from './config.js';
import { computeScorecard, getMaxReplayBalls } from './cricket.js';
import type { KrikbuzzDB } from './db.js';
import type { MatchPubSub, PubSubMessage } from './pubsub.js';

interface TrackedSocket extends WebSocket {
  isAlive?: boolean;
  matchId?: string;
}

export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly matchClients = new Map<string, Set<TrackedSocket>>();
  private readonly heartbeatTimer: NodeJS.Timeout;

  constructor(
    httpServer: HttpServer,
    private readonly db: KrikbuzzDB,
    private readonly pubsub: MatchPubSub
  ) {
    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws',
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
  }

  getClientCount(matchId?: string): number {
    if (matchId) return this.matchClients.get(matchId)?.size || 0;
    return this.wss.clients.size;
  }

  private safeSend(socket: WebSocket, payload: Record<string, unknown>): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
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
    if (!this.matchClients.has(matchId)) {
      this.matchClients.set(matchId, new Set());
    }
    this.matchClients.get(matchId)!.add(socket);

    // Subscribe FIRST in replay-buffering mode so zero live balls are ever lost between replay & live!
    let replaying = true;
    let lastSentSeq = sinceSeq ?? -1;
    const queuedLive: PubSubMessage[] = [];

    const deliver = (msg: PubSubMessage) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        if (msg.seq <= lastSentSeq) return; // Dedupe already-replayed ball
        lastSentSeq = msg.seq;
      }
      const { _origin, ...clean } = msg;
      this.safeSend(socket, clean);
    };

    const unsubscribe = this.pubsub.subscribe(matchId, (msg) => {
      if (replaying) {
        queuedLive.push(msg);
      } else {
        deliver(msg);
      }
    });

    // Handle lightweight client messages (ping/rtt check)
    socket.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; clientTs?: number };
        if (msg.type === 'ping') {
          this.safeSend(socket, { type: 'pong', clientTs: msg.clientTs, serverTs: Date.now() });
        }
      } catch {
        // ignore invalid client frames
      }
    });

    socket.on('close', () => {
      unsubscribe();
      const set = this.matchClients.get(matchId);
      if (set) {
        set.delete(socket);
        if (set.size === 0) this.matchClients.delete(matchId);
      }
    });

    socket.on('error', () => {
      unsubscribe();
    });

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

    // M3: Replay missed balls (capped to 1 full match format) strictly in ascending order BEFORE any live ball
    if (effectiveSince !== null) {
      let cursor = effectiveSince;
      let sentReplayed = 0;
      while (socket.readyState === WebSocket.OPEN && sentReplayed < maxReplayBalls) {
        const remaining = maxReplayBalls - sentReplayed;
        const batchSize = Math.min(500, remaining);
        const chunk = this.db.getBallsSince(matchId, cursor, batchSize);
        if (chunk.length === 0) break;
        for (const ball of chunk) {
          this.safeSend(socket, {
            type: 'ball',
            ...ball,
            replayed: true,
          });
          lastSentSeq = ball.seq;
          cursor = ball.seq;
          sentReplayed += 1;
        }
        if (chunk.length < batchSize) break;
      }
    } else {
      // Fresh client receives live balls strictly after current last_seq
      lastSentSeq = latestMatch.last_seq;
    }

    // Drain any live events that arrived while replaying (deduped by seq!)
    while (queuedLive.length > 0 && socket.readyState === WebSocket.OPEN) {
      const msg = queuedLive.shift()!;
      deliver(msg);
    }

    replaying = false;
  }

  close(): void {
    clearInterval(this.heartbeatTimer);
    for (const client of this.wss.clients) {
      client.close(1001, 'Server shutting down');
    }
    this.wss.close();
  }
}
