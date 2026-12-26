import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScorecard,
  DEMO_TEAM_AUS,
  DEMO_TEAM_IND,
  formatOvers,
  getKeepCycles,
  getMaxReplayBalls,
  type BallEvent,
  type MatchMeta,
} from '../server/src/cricket.js';
import { KrikbuzzDB, MAX_CHAT_MESSAGES_PER_MATCH } from '../server/src/db.js';
import { scorePredictionBucket } from '../server/src/predictions.js';
import { SlidingWindowRateLimiter } from '../server/src/ratelimit.js';
import { config } from '../server/src/config.js';
import { MatchPubSub } from '../server/src/pubsub.js';
import { MatchSimulator } from '../server/src/simulator.js';
import { generateBallCommentary, moderateChatMessage, verifyNumericGrounding } from '../server/src/ai.js';

const testMeta: MatchMeta = {
  teamA: DEMO_TEAM_IND,
  teamB: DEMO_TEAM_AUS,
  toss: 'India won the toss and elected to bat',
  series: 'Test Series',
  pitchReport: 'Flat deck',
  maxOvers: 2,
  inningsOrder: ['IND', 'AUS'],
};

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  return {
    matchId: 'demo',
    cycle: 1,
    innings: 1,
    over: 1,
    ballInOver: 1,
    legalBall: true,
    striker: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
    runsBat: 0,
    runsExtras: 0,
    extraType: null,
    runsTotal: 0,
    wicket: false,
    wicketType: null,
    dismissedBatter: null,
    commentary: '',
    commentarySource: 'grounded-fallback',
    ts: Date.now(),
    ...overrides,
  };
}

test('formatOvers uses legal balls only', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(13), '2.1');
  assert.equal(formatOvers(120), '20.0');
});

test('computeScorecard handles wides, noballs, byes, boundaries, and run outs accurately', () => {
  const balls: BallEvent[] = [
    makeBall({ seq: 1, ballInOver: 1, runsBat: 4, runsTotal: 4 }),
    makeBall({ seq: 2, ballInOver: 1, legalBall: false, extraType: 'wide', runsExtras: 1, runsTotal: 1 }),
    makeBall({ seq: 3, ballInOver: 1, legalBall: false, extraType: 'noball', runsBat: 2, runsExtras: 1, runsTotal: 3 }),
    makeBall({ seq: 4, ballInOver: 2, extraType: 'legbye', runsExtras: 1, runsTotal: 1 }),
    makeBall({ seq: 5, ballInOver: 3, runsBat: 6, runsTotal: 6 }),
    makeBall({ seq: 6, ballInOver: 4, wicket: true, wicketType: 'run out', dismissedBatter: 'Rohit Sharma' }),
  ];

  const sc = computeScorecard('demo', 1, balls, testMeta, 6);
  // 4 legal balls only (wide + noball excluded from legal count!)
  assert.equal(sc.legalBalls, 4);
  assert.equal(sc.overs, '0.4');
  // 4 + 1 + 3 + 1 + 6 + 0 = 15 runs
  assert.equal(sc.runs, 15);
  assert.equal(sc.wickets, 1);
  // Run rate = 15 / (4/6) = 22.5
  assert.equal(sc.runRate, 22.5);
  // Bowler Starc should NOT be credited with a run out wicket
  assert.equal(sc.innings1.bowlers[0].wickets, 0);
  // Extras total = 1 wide + 1 noball + 1 legbye = 3
  assert.equal(sc.innings1.extras.total, 3);
  // Bowler conceded = 4 + 1(wd) + 3(nb+bat) + 0(lb) + 6 = 14
  assert.equal(sc.innings1.bowlers[0].runs, 14);
});

test('scorePredictionBucket awards 10 exact, 3 adjacent, 0 opposite', () => {
  assert.equal(scorePredictionBucket('0-5', '0-5'), 10);
  assert.equal(scorePredictionBucket('6-10', '6-10'), 10);
  assert.equal(scorePredictionBucket('11+', '11+'), 10);
  assert.equal(scorePredictionBucket('0-5', '6-10'), 3);
  assert.equal(scorePredictionBucket('6-10', '0-5'), 3);
  assert.equal(scorePredictionBucket('6-10', '11+'), 3);
  assert.equal(scorePredictionBucket('11+', '6-10'), 3);
  assert.equal(scorePredictionBucket('0-5', '11+'), 0);
  assert.equal(scorePredictionBucket('11+', '0-5'), 0);
});

test('SlidingWindowRateLimiter enforces 5 messages per 10 seconds', () => {
  const limiter = new SlidingWindowRateLimiter(5, 10_000);
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(limiter.check('user1', t0 + i * 100).allowed, true);
  }
  const blocked = limiter.check('user1', t0 + 500);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  // After window expires, allowed again
  assert.equal(limiter.check('user1', t0 + 10_001).allowed, true);
  limiter.dispose();
});

test('verifyNumericGrounding detects invented numbers', () => {
  const allowed = new Set(['42', '28', '150.00', '150', '4', '2']);
  assert.equal(verifyNumericGrounding('Kohli scored 42 off 28 balls (SR 150.00).', allowed), true);
  assert.equal(verifyNumericGrounding('Kohli scored 97 off 28 balls.', allowed), false);
});

test('moderateChatMessage allows cricket banter and blocks abuse', async () => {
  assert.equal((await moderateChatMessage('What a shot by Kohli!! Go India!')).allowed, true);
  assert.equal((await moderateChatMessage('That was a poor delivery, easy four')).allowed, true);
  assert.equal((await moderateChatMessage('I will kill you moron')).allowed, false);
  assert.equal((await moderateChatMessage('you fucking idiot')).allowed, false);
});

test('format-aware replay cap and retention helpers scale for T20 and ODI', () => {
  // T20 (20 overs): 300 replay balls, keep 10 cycles
  assert.equal(getMaxReplayBalls(20), 300);
  assert.equal(getKeepCycles(20), 10);
  // ODI (50 overs): 750 replay balls, keep 4 cycles
  assert.equal(getMaxReplayBalls(50), 750);
  assert.equal(getKeepCycles(50), 4);
  // Safety bounds
  assert.equal(getMaxReplayBalls(2), 60);
  assert.equal(getMaxReplayBalls(90), 1000);
  assert.equal(getKeepCycles(90), 2);
});

test('pruneOldData removes old balls/summaries and caps chat while preserving users, predictions, and last_seq', () => {
  const db = new KrikbuzzDB(':memory:');
  try {
    const user = db.createUser({
      email: 'persist@test.com',
      name: 'Persist Fan',
      passwordHash: 'salt:hash',
      role: 'fan',
    });

    // Seed 12 cycles of a T20 match (keepCycles = 10 -> cycles 1 and 2 must be pruned)
    for (let c = 1; c <= 12; c++) {
      if (c > 1) db.startNewCycle('demo');
      db.insertBall({
        matchId: 'demo',
        cycle: c,
        innings: 1,
        over: 1,
        ballInOver: 1,
        legalBall: true,
        striker: 'Rohit Sharma',
        nonStriker: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runsBat: 1,
        runsExtras: 0,
        extraType: null,
        runsTotal: 1,
        wicket: false,
        wicketType: null,
        dismissedBatter: null,
        commentary: `Ball cycle ${c}`,
        commentarySource: 'grounded-fallback',
        ts: Date.now(),
      });
      db.saveInningsSummary({
        matchId: 'demo',
        cycle: c,
        innings: 1,
        summaryText: `Cycle ${c}`,
        highlights: ['h1', 'h2', 'h3'],
        source: 'grounded-fallback',
        ts: Date.now(),
      });
      if (c === 1) {
        db.createPrediction({
          matchId: 'demo',
          cycle: 1,
          userId: user.id,
          innings: 1,
          over: 2,
          bucket: '6-10',
        });
      }
    }

    // Seed more than MAX_CHAT_MESSAGES_PER_MATCH chat rows
    for (let i = 0; i < MAX_CHAT_MESSAGES_PER_MATCH + 25; i++) {
      db.insertChatMessage({
        matchId: 'demo',
        userId: user.id,
        userName: user.name,
        userRole: 'fan',
        text: `msg ${i}`,
      });
    }

    const stats = db.pruneOldData('demo');
    assert.equal(stats.keepCycles, 10);
    assert.equal(stats.deletedChat, 25);

    const remainingBalls = db.getBallsSince('demo', 0, 100);
    assert.equal(remainingBalls.length, 10);
    assert.equal(remainingBalls[0].cycle, 3);
    assert.equal(remainingBalls[9].cycle, 12);

    // Monotonic last_seq never reset
    assert.equal(db.getMatch('demo')!.last_seq, 12);
    // Users and predictions are NEVER deleted
    assert.ok(db.getUserById(user.id));
    assert.equal(db.getUserPredictions('demo', 1, user.id).length, 1);
    // Old innings summaries pruned
    assert.equal(db.getInningsSummaries('demo', 1).length, 0);
    assert.equal(db.getInningsSummaries('demo', 12).length, 1);
    // Chat capped
    assert.equal(db.getRecentChat('demo', MAX_CHAT_MESSAGES_PER_MATCH + 50).length, MAX_CHAT_MESSAGES_PER_MATCH);
  } finally {
    db.close();
  }
});

test('shouldUseLLMForBall enforces per-over cap (default 2 LLM commentaries/over) and viewer-gating', async () => {
  const db = new KrikbuzzDB(':memory:');
  const pubsub = new MatchPubSub();
  const sim = new MatchSimulator(db, pubsub, 'demo', 2500);
  const origLLM = config.llm;
  const origMode = config.llmCommentaryMode;
  const origPerOver = config.llmCommentaryPerOver;

  try {
    config.llm = { provider: 'gemini', apiKey: 'test-key', model: 'gemini-2.5-flash' };
    config.llmCommentaryMode = 'per-over';
    config.llmCommentaryPerOver = 2;

    // 0 viewers -> NEVER call LLM even on a SIX or closing balls
    sim.setViewerCheck(() => false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 1, over: 1, ballInOver: 1, runsBat: 6, runsTotal: 6 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 2, over: 1, ballInOver: 6, runsBat: 0, runsTotal: 0 })), false);

    // 1+ viewer online -> max 2 LLM calls per over (prefers 4/6/W, skips 3rd key event)
    sim.setViewerCheck(() => true);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 10, over: 1, ballInOver: 1, runsBat: 0 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 11, over: 1, ballInOver: 2, runsBat: 1 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 12, over: 1, ballInOver: 3, runsBat: 4 })), true);  // LLM #1
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 13, over: 1, ballInOver: 4, runsBat: 6 })), true);  // LLM #2
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 14, over: 1, ballInOver: 5, wicket: true })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 15, over: 1, ballInOver: 6, runsBat: 0 })), false);

    // Over 2 with no boundaries/wickets -> fills the 2 slots on balls 5 and 6
    for (let b = 1; b <= 4; b++) {
      assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 20 + b, over: 2, ballInOver: b, runsBat: 1 })), false);
    }
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 25, over: 2, ballInOver: 5, runsBat: 1 })), true); // LLM #1
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 26, over: 2, ballInOver: 6, runsBat: 1 })), true); // LLM #2

    // Over 3 with 1 boundary early -> fills slot 1 on ball 1, slot 2 on ball 6
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 31, over: 3, ballInOver: 1, runsBat: 4 })), true);  // LLM #1
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 32, over: 3, ballInOver: 2, runsBat: 1 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 33, over: 3, ballInOver: 3, runsBat: 1 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 34, over: 3, ballInOver: 4, runsBat: 1 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 35, over: 3, ballInOver: 5, runsBat: 1 })), false);
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 36, over: 3, ballInOver: 6, runsBat: 1 })), true);  // LLM #2

    // 'off' mode -> always false
    config.llmCommentaryMode = 'off';
    assert.equal(sim.shouldUseLLMForBall(makeBall({ seq: 40, over: 4, ballInOver: 6, runsBat: 6 })), false);

    // Explicit allowLLM: false returns instant grounded fallback with no network call
    const sc = computeScorecard('demo', 1, [makeBall({ seq: 1, runsBat: 4, runsTotal: 4 })], testMeta, 1);
    const comm = await generateBallCommentary(makeBall({ seq: 1, runsBat: 4, runsTotal: 4 }), sc, { allowLLM: false });
    assert.equal(comm.source, 'grounded-fallback');
    assert.ok(comm.commentary.length > 10);
  } finally {
    config.llm = origLLM;
    config.llmCommentaryMode = origMode;
    config.llmCommentaryPerOver = origPerOver;
    db.close();
  }
});

test('Turso sync hook mirrors writes and snapshot hydration restores full state cleanly', () => {
  const source = new KrikbuzzDB(':memory:');
  const replica = new KrikbuzzDB(':memory:');
  try {
    const mirrored: Array<{ sql: string; args: Array<string | number | null> }> = [];
    source.setSyncHook((sql, args) => mirrored.push({ sql, args }));
    assert.equal(source.getMode(), 'turso');
    assert.equal(replica.getMode(), 'sqlite');

    const user = source.createUser({
      email: 'aravkumar@gmail.com',
      name: 'Arav',
      passwordHash: 'salt:hash',
      role: 'fan',
    });
    source.insertBall({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 1,
      legalBall: true,
      striker: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      runsBat: 4,
      runsExtras: 0,
      extraType: null,
      runsTotal: 4,
      wicket: false,
      wicketType: null,
      dismissedBatter: null,
      commentary: 'Four!',
      commentarySource: 'grounded-fallback',
      ts: Date.now(),
    });
    source.createPrediction({
      matchId: 'demo',
      cycle: 1,
      userId: user.id,
      innings: 1,
      over: 2,
      bucket: '6-10',
    });
    source.insertChatMessage({
      matchId: 'demo',
      userId: user.id,
      userName: user.name,
      userRole: 'fan',
      text: 'Go India!',
    });

    // Writes were mirrored in order (user, ball, match.last_seq, prediction, chat)
    assert.ok(mirrored.length >= 5);
    assert.match(mirrored[0].sql, /INSERT INTO users/i);

    // Snapshot round-trip restores everything into a fresh empty DB (simulating Render wakeup!)
    const snap = source.exportSnapshot();
    replica.hydrateFromSnapshot(snap);

    assert.equal(replica.getUserByEmail('aravkumar@gmail.com')?.name, 'Arav');
    assert.equal(replica.getMatch('demo')?.last_seq, 1);
    assert.equal(replica.getBallsSince('demo', 0, 10).length, 1);
    assert.equal(replica.getUserPredictions('demo', 1, user.id).length, 1);
    assert.equal(replica.getRecentChat('demo', 10).length, 1);
  } finally {
    source.close();
    replica.close();
  }
});
