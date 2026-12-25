import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Lock, Target, Trophy, AlertCircle } from 'lucide-react';
import { api, ApiError } from '../api';
import type { LeaderboardEntry, PredictionBucket, PredictionRecord, Scorecard, User } from '../types';
import { LeaderboardTab } from './LeaderboardTab';

interface PredictionsTabProps {
  matchId: string;
  scorecard: Scorecard | null;
  user: User | null;
  leaderboard: LeaderboardEntry[];
  onRequireAuth: () => void;
}

const BUCKETS: Array<{ id: PredictionBucket; label: string; desc: string; accent: string }> = [
  { id: '0-5', label: '0–5 Runs', desc: 'Tight over / wicket', accent: 'hover:border-sky-400/60' },
  { id: '6-10', label: '6–10 Runs', desc: 'Balanced over', accent: 'hover:border-emerald-400/60' },
  { id: '11+', label: '11+ Runs', desc: 'Big hitting over', accent: 'hover:border-amber-400/60' },
];

export function PredictionsTab({
  matchId,
  scorecard,
  user,
  leaderboard,
  onRequireAuth,
}: PredictionsTabProps) {
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const nextOver = scorecard?.nextPredictableOver ?? null;

  useEffect(() => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    let active = true;
    api
      .getMyPredictions(matchId)
      .then((res) => {
        if (active) setMyPredictions(res.predictions);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [matchId, user, scorecard?.currentOver, scorecard?.cycle, leaderboard]);

  const existingForNext = nextOver
    ? myPredictions.find((p) => p.innings === nextOver.innings && p.over === nextOver.over)
    : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    setError(null);
    setSuccess(null);
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!nextOver) return;

    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, {
        innings: nextOver.innings,
        over: nextOver.over,
        bucket,
      });
      setMyPredictions((prev) => [res.prediction, ...prev]);
      setSuccess(`Locked in ${bucket} runs for Innings ${nextOver.innings}, Over ${nextOver.over}!`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit prediction.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Prediction Picker Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/25">
              <Target className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Predict Next Over</h3>
              <p className="text-[11px] text-slate-400">Exact = 10 pts · Adjacent = 3 pts · Locked when over starts</p>
            </div>
          </div>

          {nextOver ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-300 tabular-nums">
              <Clock className="h-3 w-3" aria-hidden="true" />
              Inn {nextOver.innings} · Over {nextOver.over}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-400">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Window Closed
            </span>
          )}
        </div>

        {!nextOver ? (
          <p className="text-xs text-slate-400 py-3">
            No upcoming over to predict right now. Wait for the next innings or match cycle.
          </p>
        ) : existingForNext ? (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-sm font-bold text-white">
                  You picked <span className="font-mono text-emerald-300">{existingForNext.bucket}</span> runs
                </div>
                <div className="text-xs text-slate-300">
                  Innings {existingForNext.innings}, Over {existingForNext.over} · Awaiting over completion
                </div>
              </div>
            </div>
            <span className="rounded-lg bg-slate-900/70 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              Locked
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5">
            {BUCKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={submitting}
                onClick={() => handlePredict(b.id)}
                className={`flex flex-col items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/90 px-2 py-3.5 text-center transition cursor-pointer disabled:opacity-50 hover:bg-slate-800 active:scale-[0.98] ${b.accent}`}
              >
                <span className="font-mono text-sm sm:text-base font-extrabold text-white">{b.label}</span>
                <span className="mt-1 text-[10px] sm:text-[11px] text-slate-400">{b.desc}</span>
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200" role="status">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}
        {!user && (
          <p className="mt-3 text-center text-xs text-slate-400">
            <button type="button" onClick={onRequireAuth} className="font-semibold text-emerald-400 underline hover:text-emerald-300 cursor-pointer">
              Sign in
            </button>{' '}
            to lock in predictions and climb the live leaderboard.
          </p>
        )}
      </div>

      {/* User's Recent Predictions */}
      {myPredictions.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Your Predictions</h4>
          <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scroll pr-1">
            {myPredictions.slice(0, 12).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/50 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-slate-300 tabular-nums">
                    I{p.innings}·O{p.over}
                  </span>
                  <span className="font-semibold text-white">Pick: {p.bucket}</span>
                  {p.status === 'scored' && (
                    <span className="text-slate-400">
                      (Actual: <strong className="font-mono text-slate-200">{p.actualRuns}</strong> / {p.actualBucket})
                    </span>
                  )}
                </div>
                {p.status === 'pending' ? (
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">Pending</span>
                ) : p.points === 10 ? (
                  <span className="rounded bg-emerald-500/20 border border-emerald-500/35 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                    +10 Exact
                  </span>
                ) : p.points === 3 ? (
                  <span className="rounded bg-amber-500/20 border border-amber-500/35 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                    +3 Close
                  </span>
                ) : (
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-400">
                    0 pts
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Embedded Live Leaderboard */}
      <div className="pt-2 border-t border-slate-800/80">
        <div className="flex items-center gap-2 mb-3">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">Live Leaderboard</h4>
        </div>
        <LeaderboardTab leaderboard={leaderboard} currentUserId={user?.id} compact />
      </div>
    </div>
  );
}
