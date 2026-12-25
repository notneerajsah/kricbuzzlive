export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye' | null;
export type WicketType = 'caught' | 'bowled' | 'lbw' | 'run out' | 'stumped' | null;
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface TeamRoster {
  name: string;
  shortName: string;
  color: string;
  accent: string;
  batters: string[]; // full batting order (11 players)
  bowlers: string[]; // designated bowling options (5-6 bowlers)
}

export interface MatchMeta {
  teamA: TeamRoster;
  teamB: TeamRoster;
  toss: string;
  series: string;
  pitchReport: string;
  maxOvers: number;
  inningsOrder: [string, string]; // [teamA, teamB] batting order for cycle
}

export interface BallEvent {
  id?: number;
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number; // 1-indexed (1..maxOvers)
  ballInOver: number; // 1..6 for legal balls (for wide/nb, shows current legal count in over or 0)
  legalBall: boolean;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  runsExtras: number;
  extraType: ExtraType;
  runsTotal: number;
  wicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  commentary: string;
  commentarySource: 'pending' | 'llm' | 'grounded-fallback';
  ts: number;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissalText: string;
  order: number;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  dots: number;
  wides: number;
  noballs: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  batter: string;
  runs: number;
  overs: string;
  bowler: string;
  wicketType: string;
}

export interface OverSummary {
  innings: 1 | 2;
  over: number;
  bowler: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  balls: string[]; // display tokens e.g. ["0","4","W","1","WD","6"]
}

export interface ExtrasBreakdown {
  wide: number;
  noball: number;
  bye: number;
  legbye: number;
  total: number;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  batters: BatterStat[];
  bowlers: BowlerStat[];
  extras: ExtrasBreakdown;
  fallOfWickets: FallOfWicket[];
  oversList: OverSummary[];
  completed: boolean;
  striker: string | null;
  nonStriker: string | null;
  currentBowler: string | null;
  partnership: { runs: number; balls: number };
}

export interface Scorecard {
  matchId: string;
  cycle: number;
  status: 'live' | 'innings_break' | 'completed' | 'upcoming';
  currentInnings: 1 | 2;
  currentOver: number; // next/active over (1-indexed)
  nextPredictableOver: { innings: 1 | 2; over: number } | null;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  maxOvers: number;
  striker: BatterStat | null;
  nonStriker: BatterStat | null;
  currentBowler: BowlerStat | null;
  partnership: { runs: number; balls: number };
  thisOver: string[];
  thisOverRuns: number;
  lastBall: BallEvent | null;
  innings1: InningsScorecard;
  innings2: InningsScorecard | null;
  resultText: string | null;
  lastSeq: number;
  totalBallsInCycle: number;
  updatedAt: number;
}

export interface MatchFactSheet {
  matchTitle: string;
  venue: string;
  status: string;
  resultText: string | null;
  currentInnings: 1 | 2;
  score: string;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number | null;
  requiredRunRate: number | null;
  innings1Summary: {
    team: string;
    score: string;
    overs: string;
    runRate: number;
    extras: ExtrasBreakdown;
    topScorer: { name: string; runs: number; balls: number; fours: number; sixes: number } | null;
    bestBowler: { name: string; wickets: number; runs: number; overs: string; economy: number } | null;
  };
  innings2Summary: {
    team: string;
    score: string;
    overs: string;
    runRate: number;
    extras: ExtrasBreakdown;
    topScorer: { name: string; runs: number; balls: number; fours: number; sixes: number } | null;
    bestBowler: { name: string; wickets: number; runs: number; overs: string; economy: number } | null;
  } | null;
  topScorer: { name: string; team: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number } | null;
  bestBowler: { name: string; team: string; wickets: number; runs: number; overs: string; economy: number } | null;
  mostSixes: { name: string; team: string; sixes: number; runs: number } | null;
  mostFours: { name: string; team: string; fours: number; runs: number } | null;
  biggestOver: { innings: number; over: number; bowler: string; runs: number; wickets: number } | null;
  totalFours: number;
  totalSixes: number;
  totalDotBalls: number;
  totalExtras: number;
  currentBatters: {
    striker: BatterStat | null;
    nonStriker: BatterStat | null;
    partnership: { runs: number; balls: number };
  };
  currentBowler: BowlerStat | null;
  lastBall: {
    innings: number;
    over: number;
    ballInOver: number;
    striker: string;
    bowler: string;
    runsTotal: number;
    wicket: boolean;
    wicketType: string | null;
    extraType: string | null;
  } | null;
  lastCompletedOver: OverSummary | null;
  batters: Array<BatterStat & { team: string; innings: number }>;
  bowlers: Array<BowlerStat & { team: string; innings: number }>;
  fallOfWickets: Array<FallOfWicket & { team: string; innings: number }>;
  allowedNumbers: Set<string>;
}

export const DEMO_TEAM_IND: TeamRoster = {
  name: 'India',
  shortName: 'IND',
  color: '#1d4ed8',
  accent: '#38bdf8',
  batters: [
    'Rohit Sharma',
    'Yashasvi Jaiswal',
    'Virat Kohli',
    'Suryakumar Yadav',
    'Rishabh Pant',
    'Hardik Pandya',
    'Ravindra Jadeja',
    'Axar Patel',
    'Jasprit Bumrah',
    'Arshdeep Singh',
    'Kuldeep Yadav',
  ],
  bowlers: [
    'Jasprit Bumrah',
    'Arshdeep Singh',
    'Hardik Pandya',
    'Kuldeep Yadav',
    'Ravindra Jadeja',
    'Axar Patel',
  ],
};

export const DEMO_TEAM_AUS: TeamRoster = {
  name: 'Australia',
  shortName: 'AUS',
  color: '#eab308',
  accent: '#fde047',
  batters: [
    'Travis Head',
    'Mitchell Marsh',
    'David Warner',
    'Glenn Maxwell',
    'Marcus Stoinis',
    'Tim David',
    'Matthew Wade',
    'Pat Cummins',
    'Mitchell Starc',
    'Adam Zampa',
    'Josh Hazlewood',
  ],
  bowlers: [
    'Mitchell Starc',
    'Josh Hazlewood',
    'Pat Cummins',
    'Adam Zampa',
    'Glenn Maxwell',
    'Marcus Stoinis',
  ],
};

export const SHOWCASE_TEAM_ENG: TeamRoster = {
  name: 'England',
  shortName: 'ENG',
  color: '#dc2626',
  accent: '#f87171',
  batters: [
    'Jos Buttler',
    'Phil Salt',
    'Will Jacks',
    'Jonny Bairstow',
    'Harry Brook',
    'Liam Livingstone',
    'Sam Curran',
    'Moeen Ali',
    'Jofra Archer',
    'Adil Rashid',
    'Mark Wood',
  ],
  bowlers: ['Jofra Archer', 'Mark Wood', 'Sam Curran', 'Adil Rashid', 'Moeen Ali'],
};

export const SHOWCASE_TEAM_SA: TeamRoster = {
  name: 'South Africa',
  shortName: 'SA',
  color: '#15803d',
  accent: '#4ade80',
  batters: [
    'Quinton de Kock',
    'Reeza Hendricks',
    'Aiden Markram',
    'Heinrich Klaasen',
    'David Miller',
    'Tristan Stubbs',
    'Marco Jansen',
    'Keshav Maharaj',
    'Kagiso Rabada',
    'Anrich Nortje',
    'Tabraiz Shamsi',
  ],
  bowlers: ['Kagiso Rabada', 'Anrich Nortje', 'Marco Jansen', 'Keshav Maharaj', 'Tabraiz Shamsi'],
};

export function formatOvers(legalBalls: number): string {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Format-aware WebSocket/REST replay cap covering 1 full match + extras headroom.
 * T20 (20 ov) -> 300 balls | ODI (50 ov) -> 750 balls | clamped to [60, 1000].
 */
export function getMaxReplayBalls(maxOvers: number): number {
  const safeOvers = Number.isFinite(maxOvers) && maxOvers > 0 ? maxOvers : 20;
  return Math.min(1000, Math.max(60, Math.round(safeOvers * 15)));
}

/**
 * Format-aware cycle retention keeping ~3,000 ball rows per match (~1.5-2 MB on disk).
 * T20 (20 ov) -> 10 cycles | ODI (50 ov) -> 4 cycles | minimum 2 cycles.
 */
export function getKeepCycles(maxOvers: number): number {
  const safeOvers = Number.isFinite(maxOvers) && maxOvers > 0 ? maxOvers : 20;
  return Math.max(2, Math.floor(3000 / Math.max(1, safeOvers * 14)));
}

export function ballDisplayToken(ball: Pick<BallEvent, 'wicket' | 'extraType' | 'runsBat' | 'runsExtras' | 'runsTotal'>): string {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.runsExtras > 1 ? `WD+${ball.runsExtras - 1}` : 'WD';
  if (ball.extraType === 'noball') return ball.runsBat > 0 ? `NB+${ball.runsBat}` : 'NB';
  if (ball.extraType === 'bye') return `B${ball.runsExtras}`;
  if (ball.extraType === 'legbye') return `LB${ball.runsExtras}`;
  return String(ball.runsBat);
}

function getTeamsForInnings(meta: MatchMeta, innings: 1 | 2): { batting: TeamRoster; bowling: TeamRoster } {
  const firstIsA = meta.inningsOrder[0] === meta.teamA.shortName;
  const first = firstIsA ? meta.teamA : meta.teamB;
  const second = firstIsA ? meta.teamB : meta.teamA;
  return innings === 1 ? { batting: first, bowling: second } : { batting: second, bowling: first };
}

function computeInnings(
  innings: 1 | 2,
  balls: BallEvent[],
  meta: MatchMeta,
  target: number | null
): InningsScorecard {
  const { batting, bowling } = getTeamsForInnings(meta, innings);
  const inningsBalls = balls.filter((b) => b.innings === innings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras: ExtrasBreakdown = { wide: 0, noball: 0, bye: 0, legbye: 0, total: 0 };

  const batterMap = new Map<string, BatterStat>();
  const ensureBatter = (name: string): BatterStat => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissalText: 'not out',
        order: batterMap.size + 1,
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const bowlerMap = new Map<string, BowlerStat>();
  const ensureBowler = (name: string): BowlerStat => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        dots: 0,
        wides: 0,
        noballs: 0,
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  const overMap = new Map<number, OverSummary & { bowlerRuns: number }>();
  const fallOfWickets: FallOfWicket[] = [];
  let partnershipRuns = 0;
  let partnershipBalls = 0;
  let activeStriker: string | null = batting.batters[0] || null;
  let activeNonStriker: string | null = batting.batters[1] || null;
  let currentBowler: string | null = bowling.bowlers[0] || null;

  for (const ball of inningsBalls) {
    runs += ball.runsTotal;
    if (ball.legalBall) {
      legalBalls += 1;
      partnershipBalls += 1;
    }
    partnershipRuns += ball.runsTotal;

    if (ball.extraType) {
      extras[ball.extraType] += ball.runsExtras;
      extras.total += ball.runsExtras;
    }

    const batter = ensureBatter(ball.striker);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsBat;
    if (ball.runsBat === 4) batter.fours += 1;
    if (ball.runsBat === 6) batter.sixes += 1;

    const bowler = ensureBowler(ball.bowler);
    if (ball.legalBall) {
      bowler.legalBalls += 1;
    }
    const bowlerConceded = ball.runsBat + (ball.extraType === 'wide' || ball.extraType === 'noball' ? ball.runsExtras : 0);
    bowler.runs += bowlerConceded;
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noballs += 1;
    if (ball.legalBall && bowlerConceded === 0 && !ball.wicket) {
      bowler.dots += 1;
    }

    // Over summary
    let ov = overMap.get(ball.over);
    if (!ov) {
      ov = {
        innings,
        over: ball.over,
        bowler: ball.bowler,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        balls: [],
        bowlerRuns: 0,
      };
      overMap.set(ball.over, ov);
    }
    ov.runs += ball.runsTotal;
    ov.bowlerRuns += bowlerConceded;
    if (ball.legalBall) ov.legalBalls += 1;
    if (ov.legalBalls >= 6) ov.completed = true;
    ov.balls.push(ballDisplayToken(ball));

    // Wicket handling
    if (ball.wicket) {
      wickets += 1;
      ov.wickets += 1;
      const outName = ball.dismissedBatter || ball.striker;
      const outBatter = ensureBatter(outName);
      outBatter.out = true;
      const wt = ball.wicketType || 'caught';
      if (wt === 'run out') {
        outBatter.dismissalText = `run out`;
      } else if (wt === 'bowled') {
        outBatter.dismissalText = `b ${ball.bowler}`;
        bowler.wickets += 1;
      } else if (wt === 'lbw') {
        outBatter.dismissalText = `lbw b ${ball.bowler}`;
        bowler.wickets += 1;
      } else if (wt === 'stumped') {
        outBatter.dismissalText = `st wk b ${ball.bowler}`;
        bowler.wickets += 1;
      } else {
        outBatter.dismissalText = `c fielder b ${ball.bowler}`;
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        batter: outName,
        runs,
        overs: formatOvers(legalBalls),
        bowler: ball.bowler,
        wicketType: wt,
      });
      partnershipRuns = 0;
      partnershipBalls = 0;
    }

    // Track crease rotation from last ball
    const nextPair = computeNextCrease(ball, batting.batters, batterMap, wickets);
    activeStriker = nextPair.striker;
    activeNonStriker = nextPair.nonStriker;
    currentBowler = ball.bowler;
  }

  // Finalize batter strike rates
  const batters = Array.from(batterMap.values())
    .sort((a, b) => a.order - b.order)
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? round2((b.runs / b.balls) * 100) : 0,
    }));

  // Compute maidens & economy
  const oversList: OverSummary[] = Array.from(overMap.values())
    .sort((a, b) => a.over - b.over)
    .map(({ bowlerRuns, ...rest }) => {
      if (rest.completed && bowlerRuns === 0) {
        const bw = bowlerMap.get(rest.bowler);
        if (bw) bw.maidens += 1;
      }
      return rest;
    });

  const bowlers = Array.from(bowlerMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? round2(bw.runs / (bw.legalBalls / 6)) : 0,
  }));

  const maxLegalBalls = meta.maxOvers * 6;
  const completed =
    wickets >= 10 ||
    legalBalls >= maxLegalBalls ||
    (target !== null && runs >= target);

  const runRate = legalBalls > 0 ? round2(runs / (legalBalls / 6)) : 0;
  const requiredRuns = target !== null ? Math.max(0, target - runs) : null;
  const ballsRemaining = target !== null ? Math.max(0, maxLegalBalls - legalBalls) : null;
  const requiredRunRate =
    target !== null && requiredRuns !== null && ballsRemaining !== null
      ? requiredRuns === 0
        ? 0
        : ballsRemaining > 0
          ? round2(requiredRuns / (ballsRemaining / 6))
          : 0
      : null;

  return {
    innings,
    battingTeam: batting.name,
    battingTeamShort: batting.shortName,
    bowlingTeam: bowling.name,
    bowlingTeamShort: bowling.shortName,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    batters,
    bowlers,
    extras,
    fallOfWickets,
    oversList,
    completed,
    striker: completed ? null : activeStriker,
    nonStriker: completed ? null : activeNonStriker,
    currentBowler: completed ? null : currentBowler,
    partnership: { runs: partnershipRuns, balls: partnershipBalls },
  };
}

function computeNextCrease(
  ball: BallEvent,
  roster: string[],
  batterMap: Map<string, BatterStat>,
  wicketsSoFar: number
): { striker: string | null; nonStriker: string | null } {
  let striker: string | null = ball.striker;
  let nonStriker: string | null = ball.nonStriker;

  if (ball.wicket) {
    const outName = ball.dismissedBatter || ball.striker;
    if (wicketsSoFar >= 10) {
      return { striker: null, nonStriker: null };
    }
    const nextBatter = roster.find((p) => {
      if (p === striker || p === nonStriker) return false;
      const st = batterMap.get(p);
      return !st || !st.out;
    }) || null;
    if (outName === striker) {
      striker = nextBatter;
    } else {
      nonStriker = nextBatter;
    }
  }

  // Rotate strike on odd bat runs or odd bye/legbye runs
  const runsForRotation =
    ball.extraType === 'bye' || ball.extraType === 'legbye'
      ? ball.runsExtras
      : ball.extraType === 'wide'
        ? Math.max(0, ball.runsExtras - 1)
        : ball.runsBat;

  if (runsForRotation % 2 === 1 && striker && nonStriker) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  // Rotate strike at end of over
  if (ball.legalBall && ball.ballInOver >= 6 && striker && nonStriker) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  return { striker, nonStriker };
}

export function computeScorecard(
  matchId: string,
  cycle: number,
  balls: BallEvent[],
  meta: MatchMeta,
  lastSeq: number,
  statusOverride?: 'upcoming'
): Scorecard {
  const cycleBalls = balls.filter((b) => b.cycle === cycle);
  const innings1 = computeInnings(1, cycleBalls, meta, null);
  const hasInnings2Balls = cycleBalls.some((b) => b.innings === 2);
  const target = innings1.completed ? innings1.runs + 1 : null;
  const innings2 =
    innings1.completed || hasInnings2Balls
      ? computeInnings(2, cycleBalls, meta, target ?? innings1.runs + 1)
      : null;

  let status: Scorecard['status'] = statusOverride || 'live';
  let resultText: string | null = null;
  let active = innings1;

  if (status !== 'upcoming') {
    if (innings2 && innings2.completed) {
      status = 'completed';
      active = innings2;
      if (innings2.runs >= (innings2.target ?? innings1.runs + 1)) {
        const wktsLeft = 10 - innings2.wickets;
        resultText = `${innings2.battingTeam} won by ${wktsLeft} ${wktsLeft === 1 ? 'wicket' : 'wickets'} (${innings2.ballsRemaining ?? 0} balls left)`;
      } else if (innings2.runs === innings1.runs) {
        resultText = 'Match Tied!';
      } else {
        const margin = innings1.runs - innings2.runs;
        resultText = `${innings1.battingTeam} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`;
      }
    } else if (innings1.completed && !hasInnings2Balls) {
      status = 'innings_break';
      active = innings1;
    } else if (innings2) {
      status = 'live';
      active = innings2;
    } else {
      status = 'live';
      active = innings1;
    }
  }

  const lastBall = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null;
  const activeOverNum = active.completed
    ? Math.max(1, Math.ceil(active.legalBalls / 6))
    : Math.min(meta.maxOvers, Math.floor(active.legalBalls / 6) + 1);

  const activeOverObj = active.oversList.find((o) => o.over === activeOverNum && !o.completed);
  const thisOverObj =
    activeOverObj ||
    (active.oversList.length > 0 ? active.oversList[active.oversList.length - 1] : null);

  let nextPredictableOver: { innings: 1 | 2; over: number } | null = null;
  if (status === 'live') {
    const nextOverInSame = Math.floor(active.legalBalls / 6) + 2;
    // Wait: if current over hasn't started yet (0 legal balls and no balls in it), allow predicting over 1
    const startedCurrent = active.oversList.some((o) => o.over === activeOverNum);
    if (!startedCurrent && activeOverNum <= meta.maxOvers) {
      nextPredictableOver = { innings: active.innings, over: activeOverNum };
    } else if (nextOverInSame <= meta.maxOvers) {
      nextPredictableOver = { innings: active.innings, over: nextOverInSame };
    } else if (active.innings === 1) {
      nextPredictableOver = { innings: 2, over: 1 };
    }
  } else if (status === 'innings_break') {
    nextPredictableOver = { innings: 2, over: 1 };
  }

  const strikerObj = active.striker
    ? active.batters.find((b) => b.name === active.striker) || {
        name: active.striker,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissalText: 'not out',
        order: active.batters.length + 1,
      }
    : null;

  const nonStrikerObj = active.nonStriker
    ? active.batters.find((b) => b.name === active.nonStriker) || {
        name: active.nonStriker,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissalText: 'not out',
        order: active.batters.length + 2,
      }
    : null;

  const currentBowlerObj = active.currentBowler
    ? active.bowlers.find((bw) => bw.name === active.currentBowler) || null
    : null;

  return {
    matchId,
    cycle,
    status,
    currentInnings: active.innings,
    currentOver: activeOverNum,
    nextPredictableOver,
    battingTeam: active.battingTeam,
    battingTeamShort: active.battingTeamShort,
    bowlingTeam: active.bowlingTeam,
    bowlingTeamShort: active.bowlingTeamShort,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target: active.target,
    requiredRuns: active.requiredRuns,
    ballsRemaining: active.ballsRemaining,
    requiredRunRate: active.requiredRunRate,
    maxOvers: meta.maxOvers,
    striker: strikerObj,
    nonStriker: nonStrikerObj,
    currentBowler: currentBowlerObj,
    partnership: active.partnership,
    thisOver: thisOverObj ? thisOverObj.balls : [],
    thisOverRuns: thisOverObj ? thisOverObj.runs : 0,
    lastBall,
    innings1,
    innings2,
    resultText,
    lastSeq,
    totalBallsInCycle: cycleBalls.length,
    updatedAt: Date.now(),
  };
}

export function buildFactSheet(
  matchTitle: string,
  venue: string,
  scorecard: Scorecard,
  cycleBalls: BallEvent[]
): MatchFactSheet {
  const allBatters: Array<BatterStat & { team: string; innings: number }> = [
    ...scorecard.innings1.batters.map((b) => ({ ...b, team: scorecard.innings1.battingTeam, innings: 1 })),
    ...(scorecard.innings2
      ? scorecard.innings2.batters.map((b) => ({ ...b, team: scorecard.innings2!.battingTeam, innings: 2 }))
      : []),
  ];
  const allBowlers: Array<BowlerStat & { team: string; innings: number }> = [
    ...scorecard.innings1.bowlers.map((b) => ({ ...b, team: scorecard.innings1.bowlingTeam, innings: 1 })),
    ...(scorecard.innings2
      ? scorecard.innings2.bowlers.map((b) => ({ ...b, team: scorecard.innings2!.bowlingTeam, innings: 2 }))
      : []),
  ];
  const allFow = [
    ...scorecard.innings1.fallOfWickets.map((f) => ({ ...f, team: scorecard.innings1.battingTeam, innings: 1 })),
    ...(scorecard.innings2
      ? scorecard.innings2.fallOfWickets.map((f) => ({ ...f, team: scorecard.innings2!.battingTeam, innings: 2 }))
      : []),
  ];
  const allOvers = [
    ...scorecard.innings1.oversList,
    ...(scorecard.innings2 ? scorecard.innings2.oversList : []),
  ];

  const topBatterOf = (list: BatterStat[]) => {
    if (list.length === 0) return null;
    const sorted = [...list].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
    const t = sorted[0];
    return { name: t.name, runs: t.runs, balls: t.balls, fours: t.fours, sixes: t.sixes };
  };
  const bestBowlerOf = (list: BowlerStat[]) => {
    if (list.length === 0) return null;
    const sorted = [...list].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || b.legalBalls - a.legalBalls);
    const b = sorted[0];
    return { name: b.name, wickets: b.wickets, runs: b.runs, overs: b.overs, economy: b.economy };
  };

  const topScorerRaw = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const bestBowlerRaw = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;
  const mostSixesRaw = [...allBatters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0] || null;
  const mostFoursRaw = [...allBatters].sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0] || null;
  const biggestOverRaw = [...allOvers].sort((a, b) => b.runs - a.runs || a.over - b.over)[0] || null;

  const totalFours = allBatters.reduce((s, b) => s + b.fours, 0);
  const totalSixes = allBatters.reduce((s, b) => s + b.sixes, 0);
  const totalDotBalls = cycleBalls.filter((b) => b.legalBall && b.runsTotal === 0 && !b.wicket).length;
  const totalExtras =
    scorecard.innings1.extras.total + (scorecard.innings2 ? scorecard.innings2.extras.total : 0);

  const completedOvers = allOvers.filter((o) => o.completed);
  const lastCompletedOver = completedOvers.length > 0 ? completedOvers[completedOvers.length - 1] : null;

  // Collect every number legitimately present in the fact sheet for numeric grounding verification
  const allowedNumbers = new Set<string>(['0', '1', '2', '3', '4', '5', '6', '10', '20']);
  const addNum = (val: number | null | undefined) => {
    if (val === null || val === undefined || !Number.isFinite(val)) return;
    allowedNumbers.add(String(val));
    allowedNumbers.add(String(Math.round(val)));
    allowedNumbers.add(val.toFixed(1));
    allowedNumbers.add(val.toFixed(2));
  };
  addNum(scorecard.runs);
  addNum(scorecard.wickets);
  addNum(scorecard.legalBalls);
  addNum(scorecard.runRate);
  addNum(scorecard.target);
  addNum(scorecard.requiredRuns);
  addNum(scorecard.ballsRemaining);
  addNum(scorecard.requiredRunRate);
  addNum(scorecard.maxOvers);
  addNum(scorecard.partnership.runs);
  addNum(scorecard.partnership.balls);
  addNum(totalFours);
  addNum(totalSixes);
  addNum(totalDotBalls);
  addNum(totalExtras);
  addNum(scorecard.thisOverRuns);
  for (const part of scorecard.overs.split('.')) allowedNumbers.add(part);
  for (const b of allBatters) {
    addNum(b.runs);
    addNum(b.balls);
    addNum(b.fours);
    addNum(b.sixes);
    addNum(b.strikeRate);
  }
  for (const bw of allBowlers) {
    addNum(bw.runs);
    addNum(bw.wickets);
    addNum(bw.economy);
    addNum(bw.dots);
    addNum(bw.maidens);
    addNum(bw.wides);
    addNum(bw.noballs);
    for (const part of bw.overs.split('.')) allowedNumbers.add(part);
  }
  for (const ov of allOvers) {
    addNum(ov.over);
    addNum(ov.runs);
    addNum(ov.wickets);
    addNum(ov.legalBalls);
  }
  for (const f of allFow) {
    addNum(f.wicketNumber);
    addNum(f.runs);
    for (const part of f.overs.split('.')) allowedNumbers.add(part);
  }
  for (const inn of [scorecard.innings1, scorecard.innings2]) {
    if (!inn) continue;
    addNum(inn.runs);
    addNum(inn.wickets);
    addNum(inn.runRate);
    addNum(inn.extras.total);
    addNum(inn.extras.wide);
    addNum(inn.extras.noball);
    addNum(inn.extras.bye);
    addNum(inn.extras.legbye);
    for (const part of inn.overs.split('.')) allowedNumbers.add(part);
  }

  const lb = scorecard.lastBall;
  return {
    matchTitle,
    venue,
    status: scorecard.status,
    resultText: scorecard.resultText,
    currentInnings: scorecard.currentInnings,
    score: `${scorecard.runs}/${scorecard.wickets}`,
    overs: scorecard.overs,
    runRate: scorecard.runRate,
    target: scorecard.target,
    requiredRuns: scorecard.requiredRuns,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    innings1Summary: {
      team: scorecard.innings1.battingTeam,
      score: `${scorecard.innings1.runs}/${scorecard.innings1.wickets}`,
      overs: scorecard.innings1.overs,
      runRate: scorecard.innings1.runRate,
      extras: scorecard.innings1.extras,
      topScorer: topBatterOf(scorecard.innings1.batters),
      bestBowler: bestBowlerOf(scorecard.innings1.bowlers),
    },
    innings2Summary: scorecard.innings2
      ? {
          team: scorecard.innings2.battingTeam,
          score: `${scorecard.innings2.runs}/${scorecard.innings2.wickets}`,
          overs: scorecard.innings2.overs,
          runRate: scorecard.innings2.runRate,
          extras: scorecard.innings2.extras,
          topScorer: topBatterOf(scorecard.innings2.batters),
          bestBowler: bestBowlerOf(scorecard.innings2.bowlers),
        }
      : null,
    topScorer: topScorerRaw
      ? {
          name: topScorerRaw.name,
          team: topScorerRaw.team,
          runs: topScorerRaw.runs,
          balls: topScorerRaw.balls,
          fours: topScorerRaw.fours,
          sixes: topScorerRaw.sixes,
          strikeRate: topScorerRaw.strikeRate,
        }
      : null,
    bestBowler: bestBowlerRaw
      ? {
          name: bestBowlerRaw.name,
          team: bestBowlerRaw.team,
          wickets: bestBowlerRaw.wickets,
          runs: bestBowlerRaw.runs,
          overs: bestBowlerRaw.overs,
          economy: bestBowlerRaw.economy,
        }
      : null,
    mostSixes:
      mostSixesRaw && mostSixesRaw.sixes > 0
        ? { name: mostSixesRaw.name, team: mostSixesRaw.team, sixes: mostSixesRaw.sixes, runs: mostSixesRaw.runs }
        : null,
    mostFours:
      mostFoursRaw && mostFoursRaw.fours > 0
        ? { name: mostFoursRaw.name, team: mostFoursRaw.team, fours: mostFoursRaw.fours, runs: mostFoursRaw.runs }
        : null,
    biggestOver: biggestOverRaw
      ? {
          innings: biggestOverRaw.innings,
          over: biggestOverRaw.over,
          bowler: biggestOverRaw.bowler,
          runs: biggestOverRaw.runs,
          wickets: biggestOverRaw.wickets,
        }
      : null,
    totalFours,
    totalSixes,
    totalDotBalls,
    totalExtras,
    currentBatters: {
      striker: scorecard.striker,
      nonStriker: scorecard.nonStriker,
      partnership: scorecard.partnership,
    },
    currentBowler: scorecard.currentBowler,
    lastBall: lb
      ? {
          innings: lb.innings,
          over: lb.over,
          ballInOver: lb.ballInOver,
          striker: lb.striker,
          bowler: lb.bowler,
          runsTotal: lb.runsTotal,
          wicket: lb.wicket,
          wicketType: lb.wicketType,
          extraType: lb.extraType,
        }
      : null,
    lastCompletedOver,
    batters: allBatters,
    bowlers: allBowlers,
    fallOfWickets: allFow,
    allowedNumbers,
  };
}
