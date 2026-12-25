import { config } from './config.js';
import {
  computeScorecard,
  type BallEvent,
  type ExtraType,
  type MatchMeta,
  type Scorecard,
  type WicketType,
} from './cricket.js';
import type { KrikbuzzDB, MatchRecord } from './db.js';
import { generateBallCommentary, generateInningsSummary } from './ai.js';
import { scoreCompletedOver } from './predictions.js';
import type { MatchPubSub } from './pubsub.js';

export interface SimulateOptions {
  outcome?: '0' | '1' | '2' | '3' | '4' | '6' | 'W' | 'WD' | 'NB';
}

export interface StepResult {
  ball: BallEvent | null;
  scorecard: Scorecard;
  cycleRestarted?: boolean;
}

const WICKET_TYPES: WicketType[] = ['caught', 'bowled', 'lbw', 'caught', 'stumped', 'run out', 'caught'];

function pickBowler(meta: MatchMeta, innings: 1 | 2, overNum: number): string {
  const firstIsA = meta.inningsOrder[0] === meta.teamA.shortName;
  const bowlingTeam = innings === 1 ? (firstIsA ? meta.teamB : meta.teamA) : firstIsA ? meta.teamA : meta.teamB;
  const list = bowlingTeam.bowlers;
  // Rotate bowlers sensibly so no bowler bowls consecutive overs
  const rotation = [0, 1, 2, 0, 3, 4, 3, 4, 2, 5, 3, 4, 1, 2, 5, 0, 1, 2, 0, 1];
  const idx = rotation[(overNum - 1) % rotation.length] % list.length;
  return list[idx];
}

function chooseOutcome(
  overNum: number,
  maxOvers: number,
  wickets: number,
  forced?: SimulateOptions['outcome']
): { runsBat: number; runsExtras: number; extraType: ExtraType; legalBall: boolean; wicket: boolean; wicketType: WicketType } {
  if (forced) {
    switch (forced) {
      case '0': return { runsBat: 0, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
      case '1': return { runsBat: 1, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
      case '2': return { runsBat: 2, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
      case '3': return { runsBat: 3, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
      case '4': return { runsBat: 4, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
      case '6': return { runsBat: 6, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
      case 'W': return { runsBat: 0, runsExtras: 0, extraType: null, legalBall: true, wicket: true, wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)] };
      case 'WD': return { runsBat: 0, runsExtras: 1, extraType: 'wide', legalBall: false, wicket: false, wicketType: null };
      case 'NB': return { runsBat: 1, runsExtras: 1, extraType: 'noball', legalBall: false, wicket: false, wicketType: null };
    }
  }

  // Phase-aware realistic T20 scoring distribution
  const isPowerplay = overNum <= Math.min(6, Math.ceil(maxOvers * 0.3));
  const isDeath = overNum >= Math.max(1, maxOvers - 4);
  const r = Math.random();

  if (r < 0.04) {
    return { runsBat: 0, runsExtras: 1, extraType: 'wide', legalBall: false, wicket: false, wicketType: null };
  }
  if (r < 0.055) {
    const nbBat = Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0;
    return { runsBat: nbBat, runsExtras: 1, extraType: 'noball', legalBall: false, wicket: false, wicketType: null };
  }
  if (r < 0.07) {
    return { runsBat: 0, runsExtras: 1, extraType: 'legbye', legalBall: true, wicket: false, wicketType: null };
  }

  const wicketProb = isDeath ? 0.09 : wickets >= 7 ? 0.065 : isPowerplay ? 0.055 : 0.05;
  const r2 = Math.random();
  if (r2 < wicketProb) {
    return {
      runsBat: 0,
      runsExtras: 0,
      extraType: null,
      legalBall: true,
      wicket: true,
      wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
    };
  }

  if (isDeath) {
    if (r2 < 0.24) return { runsBat: 0, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    if (r2 < 0.50) return { runsBat: 1, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    if (r2 < 0.65) return { runsBat: 2, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    if (r2 < 0.84) return { runsBat: 4, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    return { runsBat: 6, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }

  if (isPowerplay) {
    if (r2 < 0.36) return { runsBat: 0, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    if (r2 < 0.66) return { runsBat: 1, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    if (r2 < 0.76) return { runsBat: 2, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    if (r2 < 0.91) return { runsBat: 4, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
    return { runsBat: 6, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  }

  // Middle overs
  if (r2 < 0.34) return { runsBat: 0, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  if (r2 < 0.72) return { runsBat: 1, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  if (r2 < 0.84) return { runsBat: 2, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  if (r2 < 0.86) return { runsBat: 3, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  if (r2 < 0.95) return { runsBat: 4, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
  return { runsBat: 6, runsExtras: 0, extraType: null, legalBall: true, wicket: false, wicketType: null };
}

export class MatchSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private cooldownTicks = 0;
  private hasActiveViewers: (matchId: string) => boolean = () => true;
  private readonly llmCommentaryCountByOver = new Map<string, number>();

  constructor(
    private readonly db: KrikbuzzDB,
    private readonly pubsub: MatchPubSub,
    private readonly matchId: string = 'demo',
    private readonly intervalMs: number = config.simulatorIntervalMs
  ) {}

  setViewerCheck(fn: (matchId: string) => boolean): void {
    this.hasActiveViewers = fn;
  }

  /**
   * Decides whether a ball should invoke the external LLM for commentary.
   * Defaults to 'per-over': max N LLM commentaries per over (default 2; prefers 4/6/W,
   * filling any remaining slots on the closing legal balls of the over),
   * and strictly 0 calls when no viewers are connected (uses grounded fallback instead).
   */
  shouldUseLLMForBall(ball: BallEvent): boolean {
    if (config.llm.provider === 'none') return false;
    if (config.llmCommentaryMode === 'off') return false;
    if (!this.hasActiveViewers(ball.matchId)) return false;

    const isKeyEvent = ball.wicket || ball.runsBat === 4 || ball.runsBat === 6;
    if (config.llmCommentaryMode === 'all') return true;
    if (config.llmCommentaryMode === 'events') return isKeyEvent;

    // 'per-over' mode (default): at most config.llmCommentaryPerOver LLM calls per over
    const maxPerOver = config.llmCommentaryPerOver;
    const overKey = `${ball.matchId}:${ball.cycle}:${ball.innings}:${ball.over}`;
    const used = this.llmCommentaryCountByOver.get(overKey) || 0;
    if (used >= maxPerOver) return false;

    const remainingSlots = maxPerOver - used;
    const mustFillOnLegalBall = ball.legalBall && 6 - ball.ballInOver < remainingSlots;
    if (isKeyEvent || mustFillOnLegalBall) {
      this.llmCommentaryCountByOver.set(overKey, used + 1);
      return true;
    }
    return false;
  }

  isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    // Seed an opening few balls on a brand new empty demo DB so fans see instant rich state!
    const match = this.db.getMatch(this.matchId);
    if (match && match.last_seq === 0) {
      const seededSteps: Array<{ ball: BallEvent; scorecard: Scorecard }> = [];
      for (let i = 0; i < 10; i++) {
        const res = this.step({ generateAsyncCommentary: false });
        if (res.ball) seededSteps.push({ ball: res.ball, scorecard: res.scorecard });
      }
      // Patch immediate grounded commentary using each ball's exact scorecard snapshot (0 LLM tokens on boot!)
      for (const s of seededSteps) {
        void this.attachCommentary(s.ball, s.scorecard, false);
      }
    }

    this.timer = setInterval(() => {
      try {
        if (this.cooldownTicks > 0) {
          this.cooldownTicks -= 1;
          return;
        }
        const res = this.step();
        if (res.cycleRestarted) {
          // Brief pause after restart only happens after completion cooldown
          this.cooldownTicks = 0;
        } else if (res.scorecard.status === 'innings_break') {
          this.cooldownTicks = 2; // ~5s innings break breather
        } else if (res.scorecard.status === 'completed') {
          this.cooldownTicks = 3; // ~7.5s post-match celebration before auto-looping
        }
      } catch (err) {
        console.error(`[Simulator:${this.matchId}] tick error:`, err);
      }
    }, this.intervalMs);
    this.timer.unref();
    console.log(`[Simulator] Running always-live '${this.matchId}' every ${this.intervalMs}ms.`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
  }

  getScorecard(matchId: string = this.matchId): Scorecard | null {
    const match = this.db.getMatch(matchId);
    if (!match) return null;
    const cycleBalls = this.db.getBallsForCycle(matchId, match.cycle);
    return computeScorecard(
      match.id,
      match.cycle,
      cycleBalls,
      match.meta,
      match.last_seq,
      match.status === 'upcoming' ? 'upcoming' : undefined
    );
  }

  resetCycle(targetMatchId: string = this.matchId): Scorecard {
    const updated = this.db.startNewCycle(targetMatchId);
    for (const key of this.llmCommentaryCountByOver.keys()) {
      if (key.startsWith(`${targetMatchId}:`)) this.llmCommentaryCountByOver.delete(key);
    }
    const scorecard = computeScorecard(updated.id, updated.cycle, [], updated.meta, updated.last_seq);
    this.pubsub.publish(targetMatchId, {
      type: 'match_reset',
      cycle: updated.cycle,
      lastSeq: updated.last_seq,
      scorecard,
      toss: updated.meta.toss,
    });
    return scorecard;
  }

  step(
    opts: SimulateOptions & { targetMatchId?: string; generateAsyncCommentary?: boolean } = {}
  ): StepResult {
    const targetMatchId = opts.targetMatchId || this.matchId;
    const generateAsync = opts.generateAsyncCommentary !== false;
    let match: MatchRecord | null = this.db.getMatch(targetMatchId);
    if (!match) throw new Error(`Match ${targetMatchId} not found`);

    const cycleBalls = this.db.getBallsForCycle(targetMatchId, match.cycle);
    const currentCard = computeScorecard(
      match.id,
      match.cycle,
      cycleBalls,
      match.meta,
      match.last_seq,
      match.status === 'upcoming' ? 'upcoming' : undefined
    );

    // If match finished, loop cleanly to a new cycle while keeping seq monotonically increasing!
    if (currentCard.status === 'completed') {
      match = this.db.startNewCycle(targetMatchId);
      for (const key of this.llmCommentaryCountByOver.keys()) {
        if (key.startsWith(`${targetMatchId}:`)) this.llmCommentaryCountByOver.delete(key);
      }
      const freshCard = computeScorecard(match.id, match.cycle, [], match.meta, match.last_seq);
      this.pubsub.publish(targetMatchId, {
        type: 'match_reset',
        cycle: match.cycle,
        lastSeq: match.last_seq,
        scorecard: freshCard,
        toss: match.meta.toss,
      });
      // Immediately bowl the first ball of the new cycle so every step produces a ball
      const firstBallResult = this.bowlNextDelivery(match, freshCard, [], opts.outcome, generateAsync);
      return { ...firstBallResult, cycleRestarted: true };
    }

    if (match.status === 'upcoming') {
      this.db.updateMatchStatus(match.id, 'live');
    }

    return this.bowlNextDelivery(match, currentCard, cycleBalls, opts.outcome, generateAsync);
  }

  private bowlNextDelivery(
    match: MatchRecord,
    currentCard: Scorecard,
    existingCycleBalls: BallEvent[],
    forcedOutcome: SimulateOptions['outcome'],
    generateAsync: boolean
  ): StepResult {
    const isInnings2 = currentCard.status === 'innings_break' || currentCard.currentInnings === 2;
    const innings: 1 | 2 = isInnings2 ? 2 : 1;
    const firstIsA = match.meta.inningsOrder[0] === match.meta.teamA.shortName;
    const battingTeam = innings === 1 ? (firstIsA ? match.meta.teamA : match.meta.teamB) : firstIsA ? match.meta.teamB : match.meta.teamA;

    const innState = innings === 1 ? currentCard.innings1 : currentCard.innings2;
    const legalBallsSoFar = innState && currentCard.status !== 'innings_break' ? innState.legalBalls : 0;
    const wicketsSoFar = innState && currentCard.status !== 'innings_break' ? innState.wickets : 0;

    const overNum = Math.floor(legalBallsSoFar / 6) + 1;
    const legalInThisOver = legalBallsSoFar % 6;

    const striker =
      currentCard.status === 'innings_break' || !innState || !innState.striker
        ? battingTeam.batters[0]
        : innState.striker;
    const nonStriker =
      currentCard.status === 'innings_break' || !innState || !innState.nonStriker
        ? battingTeam.batters[1]
        : innState.nonStriker;
    const bowler = pickBowler(match.meta, innings, overNum);

    const outcome = chooseOutcome(overNum, match.max_overs, wicketsSoFar, forcedOutcome);
    const ballInOver = outcome.legalBall ? legalInThisOver + 1 : legalInThisOver;
    const runsTotal = outcome.runsBat + outcome.runsExtras;
    const dismissedBatter = outcome.wicket
      ? outcome.wicketType === 'run out' && Math.random() < 0.3
        ? nonStriker
        : striker
      : null;

    // 1. Persist ball atomically with monotonic seq
    const insertedBall = this.db.insertBall({
      matchId: match.id,
      cycle: match.cycle,
      innings,
      over: overNum,
      ballInOver,
      legalBall: outcome.legalBall,
      striker,
      nonStriker,
      bowler,
      runsBat: outcome.runsBat,
      runsExtras: outcome.runsExtras,
      extraType: outcome.extraType,
      runsTotal,
      wicket: outcome.wicket,
      wicketType: outcome.wicketType,
      dismissedBatter,
      commentary: '',
      commentarySource: 'pending',
      ts: Date.now(),
    });

    // 2. Recompute exact scorecard to the ball
    const updatedBalls = [...existingCycleBalls, insertedBall];
    const updatedScorecard = computeScorecard(
      match.id,
      match.cycle,
      updatedBalls,
      match.meta,
      insertedBall.seq
    );

    // Sync match status in DB
    if (updatedScorecard.status !== match.status) {
      this.db.updateMatchStatus(match.id, updatedScorecard.status);
    }

    // 3. Broadcast ball IMMEDIATELY (never blocked by AI commentary!)
    this.pubsub.publish(match.id, {
      type: 'ball',
      ...insertedBall,
      scorecard: updatedScorecard,
    });

    // 4. Check if over completed (or innings ended) -> score predictions & update leaderboard
    const overCompleted = outcome.legalBall && ballInOver === 6;
    const inningsNowDone =
      (innings === 1 && updatedScorecard.innings1.completed) ||
      (innings === 2 && Boolean(updatedScorecard.innings2?.completed));

    if (overCompleted || inningsNowDone) {
      const scored = scoreCompletedOver(this.db, match.id, match.cycle, innings, overNum);
      if (scored) {
        this.pubsub.publish(match.id, {
          type: 'prediction_scored',
          cycle: match.cycle,
          innings: scored.innings,
          over: scored.over,
          actualRuns: scored.actualRuns,
          actualBucket: scored.actualBucket,
          scoredCount: scored.scoredCount,
          scoredPredictions: scored.scoredPredictions,
          leaderboard: scored.leaderboard,
        });
        this.pubsub.publish(match.id, {
          type: 'leaderboard',
          leaderboard: scored.leaderboard,
        });
      }
    }

    // 5. G2: Generate innings summary asynchronously when innings completes
    if (inningsNowDone) {
      const finishedInn = innings === 1 ? updatedScorecard.innings1 : updatedScorecard.innings2!;
      const alreadyExists = this.db
        .getInningsSummaries(match.id, match.cycle)
        .some((s) => s.innings === innings);
      if (!alreadyExists) {
        const allowSummaryLLM = this.hasActiveViewers(match.id);
        void (async () => {
          const summary = await generateInningsSummary(finishedInn, match.title, {
            allowLLM: allowSummaryLLM,
          });
          const record = {
            matchId: match.id,
            cycle: match.cycle,
            innings,
            summaryText: summary.summaryText,
            highlights: summary.highlights,
            source: summary.source,
            ts: Date.now(),
          };
          this.db.saveInningsSummary(record);
          this.pubsub.publish(match.id, {
            type: 'innings_summary',
            summary: record,
          });
        })();
      }
    }

    // 6. M6(a): Generate AI commentary asynchronously so it NEVER blocks live fan-out!
    if (generateAsync) {
      const allowLLM = this.shouldUseLLMForBall(insertedBall);
      void this.attachCommentary(insertedBall, updatedScorecard, allowLLM);
    }

    return { ball: insertedBall, scorecard: updatedScorecard };
  }

  private async attachCommentary(
    ball: BallEvent,
    scorecard: Scorecard,
    allowLLM: boolean
  ): Promise<void> {
    try {
      const { commentary, source } = await generateBallCommentary(ball, scorecard, { allowLLM });
      this.db.updateBallCommentary(ball.matchId, ball.seq, commentary, source);
      this.pubsub.publish(ball.matchId, {
        type: 'commentary',
        seq: ball.seq,
        cycle: ball.cycle,
        commentary,
        commentarySource: source,
      });
    } catch (err) {
      console.error(`[Simulator] Commentary failed for seq=${ball.seq}:`, err);
    }
  }
}
