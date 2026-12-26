export type Role = 'fan' | 'admin';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  authProvider?: string;
  avatarUrl?: string | null;
  createdAt: number;
}

export interface OAuthProviderInfo {
  id: 'google' | 'facebook' | 'github';
  name: string;
  enabled: boolean;
  envKeys: [string, string];
}

export interface TeamInfo {
  name: string;
  shortName: string;
  color: string;
  accent: string;
}

export interface BallEvent {
  matchId: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  legalBall: boolean;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  runsExtras: number;
  extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  runsTotal: number;
  wicket: boolean;
  wicketType: string | null;
  dismissedBatter: string | null;
  commentary: string;
  commentarySource: 'pending' | 'llm' | 'grounded-fallback';
  ts: number;
  replayed?: boolean;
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
  balls: string[];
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
  currentOver: number;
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

export interface MatchSummary {
  id: string;
  title: string;
  series: string;
  teamA: TeamInfo;
  teamB: TeamInfo;
  format: string;
  maxOvers: number;
  venue: string;
  toss: string;
  pitchReport: string;
  status: Scorecard['status'];
  cycle: number;
  lastSeq: number;
  viewerCount: number;
  scorecard?: Scorecard;
}

export interface PredictionRecord {
  id: number;
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  createdAt: number;
  scoredAt: number | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  userRole: Role;
  text: string;
  ts: number;
}

export interface InningsSummaryRecord {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  summaryText: string;
  highlights: string[];
  source: string;
  ts: number;
}

export interface AskResponse {
  answer: string;
  grounded: boolean;
  refused: boolean;
  citations: string[];
  provider: string;
}

export interface PredictionScoredToast {
  innings: 1 | 2;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
  points?: number;
}
