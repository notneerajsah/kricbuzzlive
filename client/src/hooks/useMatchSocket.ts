import { useEffect, useRef, useState } from 'react';
import { loadOfflineScorecard, saveOfflineScorecard } from '../api';
import type {
  BallEvent,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  PredictionScoredToast,
  Scorecard,
} from '../types';

export type ConnectionState = 'connecting' | 'live' | 'syncing' | 'offline';

export interface BallFlashEvent {
  id: number;
  label: string;
  detail: string;
  kind: 'four' | 'six' | 'wicket';
}

interface UseMatchSocketOptions {
  matchId: string;
  currentUserId?: string;
  wicketAlertsEnabled: boolean;
  soundEnabled: boolean;
  onPredictionScored?: (toast: PredictionScoredToast) => void;
}

function playWicketChime(kind: 'wicket' | 'six'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    if (kind === 'wicket') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.35);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.start(now);
      osc.stop(now + 0.4);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.08);
      osc.frequency.setValueAtTime(784, now + 0.16);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  } catch {
    // ignore audio restrictions
  }
}

function fireWicketNotification(ball: BallEvent, scorecard?: Scorecard): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const title = `WICKET! ${scorecard ? `${scorecard.battingTeamShort} ${scorecard.runs}/${scorecard.wickets}` : ''}`;
  const body = `${ball.dismissedBatter || ball.striker} out (${ball.wicketType || 'wicket'}) b ${ball.bowler}`;
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, { body, icon: '/icon.svg', tag: `wkt-${ball.seq}` }))
        .catch(() => new Notification(title, { body, icon: '/icon.svg' }));
    } else {
      new Notification(title, { body, icon: '/icon.svg' });
    }
  } catch {
    // ignore
  }
}

export function useMatchSocket({
  matchId,
  currentUserId,
  wicketAlertsEnabled,
  soundEnabled,
  onPredictionScored,
}: UseMatchSocketOptions) {
  const [status, setStatus] = useState<ConnectionState>('connecting');
  const [scorecard, setScorecard] = useState<Scorecard | null>(() => loadOfflineScorecard(matchId)?.scorecard ?? null);
  const [cachedAt, setCachedAt] = useState<number | null>(() => loadOfflineScorecard(matchId)?.savedAt ?? null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryRecord[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [viewerCount, setViewerCount] = useState<number>(1);
  const [replayedNotice, setReplayedNotice] = useState<number>(0);
  const [flashEvent, setFlashEvent] = useState<BallFlashEvent | null>(null);
  const [lastSeq, setLastSeq] = useState<number>(0);

  const lastSeqRef = useRef<number>(0);
  const hasConnectedOnceRef = useRef<boolean>(false);
  const currentUserIdRef = useRef(currentUserId);
  const wicketAlertsRef = useRef(wicketAlertsEnabled);
  const soundRef = useRef(soundEnabled);
  const onScoredRef = useRef(onPredictionScored);
  currentUserIdRef.current = currentUserId;
  wicketAlertsRef.current = wicketAlertsEnabled;
  soundRef.current = soundEnabled;
  onScoredRef.current = onPredictionScored;

  useEffect(() => {
    // Reset state when switching matches
    lastSeqRef.current = 0;
    hasConnectedOnceRef.current = false;
    setLastSeq(0);
    setBalls([]);
    setChat([]);
    setLeaderboard([]);
    setSummaries([]);
    setReplayedNotice(0);
    setFlashEvent(null);
    const offline = loadOfflineScorecard(matchId);
    setScorecard(offline?.scorecard ?? null);
    setCachedAt(offline?.savedAt ?? null);

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let flashTimer: number | null = null;
    let replayTimer: number | null = null;
    let backoffMs = 800;

    const triggerFlash = (ev: BallFlashEvent) => {
      setFlashEvent(ev);
      if (flashTimer) window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(() => setFlashEvent(null), 3200);
    };

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const base = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}`;
      const isReconnect = hasConnectedOnceRef.current && lastSeqRef.current > 0;
      const url = isReconnect ? `${base}&since=${lastSeqRef.current}` : base;

      setStatus(isReconnect ? 'syncing' : 'connecting');
      ws = new WebSocket(url);

      let replayedInThisSession = 0;

      ws.onopen = () => {
        if (disposed) return;
        hasConnectedOnceRef.current = true;
        backoffMs = 800;
        setStatus('live');
        setCachedAt(null);

        // Start ping/pong RTT latency monitor
        if (pingTimer) window.clearInterval(pingTimer);
        ws?.send(JSON.stringify({ type: 'ping', clientTs: Date.now() }));
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', clientTs: Date.now() }));
          }
        }, 12_000);
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = String(msg.type || '');

        if (type === 'pong' && typeof msg.clientTs === 'number') {
          setLatencyMs(Math.max(1, Date.now() - msg.clientTs));
          return;
        }

        if (type === 'hello') {
          if (msg.scorecard) {
            const sc = msg.scorecard as Scorecard;
            setScorecard(sc);
            saveOfflineScorecard(matchId, sc);
          }
          if (Array.isArray(msg.recentBalls)) {
            const recent = msg.recentBalls as BallEvent[];
            setBalls([...recent].reverse());
          }
          if (Array.isArray(msg.chat)) setChat(msg.chat as ChatMessage[]);
          if (Array.isArray(msg.leaderboard)) setLeaderboard(msg.leaderboard as LeaderboardEntry[]);
          if (Array.isArray(msg.summaries)) setSummaries(msg.summaries as InningsSummaryRecord[]);
          if (typeof msg.viewerCount === 'number') setViewerCount(msg.viewerCount);
          if (!isReconnect && typeof msg.lastSeq === 'number') {
            lastSeqRef.current = msg.lastSeq;
            setLastSeq(msg.lastSeq);
          }
          setStatus('live');
          return;
        }

        if (type === 'ball') {
          const ball = msg as unknown as BallEvent & { scorecard?: Scorecard; replayed?: boolean };
          if (ball.seq <= lastSeqRef.current && hasConnectedOnceRef.current && isReconnect) {
            return;
          }
          if (ball.seq > lastSeqRef.current) {
            lastSeqRef.current = ball.seq;
            setLastSeq(ball.seq);
          }

          if (ball.replayed) {
            replayedInThisSession += 1;
            setReplayedNotice(replayedInThisSession);
            if (replayTimer) window.clearTimeout(replayTimer);
            replayTimer = window.setTimeout(() => setReplayedNotice(0), 4000);
          }

          setBalls((prev) => {
            if (prev.some((b) => b.seq === ball.seq)) return prev;
            return [ball, ...prev].slice(0, 60);
          });

          if (ball.scorecard) {
            setScorecard(ball.scorecard);
            saveOfflineScorecard(matchId, ball.scorecard);
          }

          // Flash banner + wicket notifications only for live deliveries
          if (!ball.replayed) {
            if (ball.wicket) {
              triggerFlash({
                id: ball.seq,
                label: 'WICKET!',
                detail: `${ball.dismissedBatter || ball.striker} (${ball.wicketType || 'out'}) · ${ball.bowler}`,
                kind: 'wicket',
              });
              if (wicketAlertsRef.current) fireWicketNotification(ball, ball.scorecard);
              if (soundRef.current) playWicketChime('wicket');
            } else if (ball.runsBat === 6) {
              triggerFlash({
                id: ball.seq,
                label: 'SIX!',
                detail: `${ball.striker} launches ${ball.bowler} into the stands`,
                kind: 'six',
              });
              if (soundRef.current) playWicketChime('six');
            } else if (ball.runsBat === 4) {
              triggerFlash({
                id: ball.seq,
                label: 'FOUR!',
                detail: `${ball.striker} finds the boundary off ${ball.bowler}`,
                kind: 'four',
              });
            }
          }
          return;
        }

        if (type === 'commentary') {
          const seq = Number(msg.seq);
          const commentary = String(msg.commentary || '');
          const commentarySource = (msg.commentarySource as BallEvent['commentarySource']) || 'grounded-fallback';
          setBalls((prev) =>
            prev.map((b) => (b.seq === seq ? { ...b, commentary, commentarySource } : b))
          );
          return;
        }

        if (type === 'chat' && msg.message) {
          const chatMsg = msg.message as ChatMessage;
          setChat((prev) => {
            if (prev.some((m) => m.id === chatMsg.id)) return prev;
            return [...prev, chatMsg].slice(-80);
          });
          return;
        }

        if (type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
          setLeaderboard(msg.leaderboard as LeaderboardEntry[]);
          return;
        }

        if (type === 'prediction_scored') {
          if (Array.isArray(msg.leaderboard)) setLeaderboard(msg.leaderboard as LeaderboardEntry[]);
          const list = Array.isArray(msg.scoredPredictions)
            ? (msg.scoredPredictions as Array<{ userId: string; points: number }>)
            : [];
          const mine = currentUserIdRef.current
            ? list.find((p) => p.userId === currentUserIdRef.current)
            : undefined;
          onScoredRef.current?.({
            innings: Number(msg.innings) as 1 | 2,
            over: Number(msg.over),
            actualRuns: Number(msg.actualRuns),
            actualBucket: msg.actualBucket as PredictionScoredToast['actualBucket'],
            points: mine?.points,
          });
          return;
        }

        if (type === 'innings_summary' && msg.summary) {
          const summary = msg.summary as InningsSummaryRecord;
          setSummaries((prev) => {
            const filtered = prev.filter(
              (s) => !(s.cycle === summary.cycle && s.innings === summary.innings)
            );
            return [...filtered, summary].sort((a, b) => a.innings - b.innings);
          });
          return;
        }

        if (type === 'match_reset') {
          setBalls([]);
          setSummaries([]);
          if (msg.scorecard) {
            const sc = msg.scorecard as Scorecard;
            setScorecard(sc);
            saveOfflineScorecard(matchId, sc);
          }
          return;
        }
      };

      ws.onclose = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        if (disposed) return;
        setStatus('offline');
        // Add +/-30% jitter to avoid thundering-herd reconnect storms at 15k-100k viewers
        const jitterFactor = 0.7 + Math.random() * 0.6;
        const delayMs = Math.round(backoffMs * jitterFactor);
        reconnectTimer = window.setTimeout(() => {
          backoffMs = Math.min(8000, backoffMs * 1.6);
          connect();
        }, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const handleOnline = () => {
      if (ws?.readyState !== WebSocket.OPEN) {
        if (reconnectTimer) window.clearTimeout(reconnectTimer);
        connect();
      }
    };
    const handleOffline = () => setStatus('offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    connect();

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      if (flashTimer) window.clearTimeout(flashTimer);
      if (replayTimer) window.clearTimeout(replayTimer);
      ws?.close();
    };
  }, [matchId]);

  return {
    status,
    scorecard,
    cachedAt,
    balls,
    chat,
    leaderboard,
    summaries,
    latencyMs,
    viewerCount,
    replayedNotice,
    flashEvent,
    lastSeq,
  };
}
