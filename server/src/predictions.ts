import { bucketForRuns, type PredictionBucket } from './cricket.js';
import type { KrikbuzzDB, LeaderboardEntry, PredictionRecord } from './db.js';

export const VALID_BUCKETS: PredictionBucket[] = ['0-5', '6-10', '11+'];

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export function isValidBucket(value: unknown): value is PredictionBucket {
  return typeof value === 'string' && (VALID_BUCKETS as string[]).includes(value);
}

/**
 * Scoring rules (M4):
 * - Exact bucket match: 10 points
 * - Adjacent ("next") bucket: 3 points
 * - Opposite bucket (0-5 vs 11+): 0 points
 */
export function scorePredictionBucket(predicted: PredictionBucket, actual: PredictionBucket): number {
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual]);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export interface ScoredOutcome {
  innings: 1 | 2;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
  scoredCount: number;
  scoredPredictions: Array<{
    userId: string;
    bucket: PredictionBucket;
    points: number;
  }>;
  leaderboard: LeaderboardEntry[];
}

export function scoreCompletedOver(
  db: KrikbuzzDB,
  matchId: string,
  cycle: number,
  innings: 1 | 2,
  over: number
): ScoredOutcome | null {
  const pending: PredictionRecord[] = db.getPendingPredictionsForOver(matchId, cycle, innings, over);
  const actualRuns = db.getOverTotalRuns(matchId, cycle, innings, over);
  const actualBucket = bucketForRuns(actualRuns);

  const scoredPredictions: ScoredOutcome['scoredPredictions'] = [];
  for (const pred of pending) {
    const pts = scorePredictionBucket(pred.bucket, actualBucket);
    db.markPredictionScored(pred.id, actualRuns, actualBucket, pts);
    scoredPredictions.push({
      userId: pred.userId,
      bucket: pred.bucket,
      points: pts,
    });
  }

  return {
    innings,
    over,
    actualRuns,
    actualBucket,
    scoredCount: scoredPredictions.length,
    scoredPredictions,
    leaderboard: db.getLeaderboard(matchId),
  };
}
