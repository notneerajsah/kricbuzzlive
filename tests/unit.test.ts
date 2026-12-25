import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeScorecard,
  DEMO_TEAM_AUS,
  DEMO_TEAM_IND,
  formatOvers,
  type BallEvent,
  type MatchMeta,
} from '../server/src/cricket.js';
import { scorePredictionBucket } from '../server/src/predictions.js';
import { SlidingWindowRateLimiter } from '../server/src/ratelimit.js';
import { moderateChatMessage, verifyNumericGrounding } from '../server/src/ai.js';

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
