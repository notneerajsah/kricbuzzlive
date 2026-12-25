import { Crown, Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '../types';

interface LeaderboardTabProps {
  leaderboard: LeaderboardEntry[];
  currentUserId?: string;
  compact?: boolean;
}

export function LeaderboardTab({ leaderboard, currentUserId, compact = false }: LeaderboardTabProps) {
  if (leaderboard.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-4 py-8 text-center">
        <Trophy className="mx-auto h-7 w-7 text-slate-600 mb-2" aria-hidden="true" />
        <p className="text-xs sm:text-sm font-semibold text-slate-300">No predictions scored yet</p>
        <p className="mt-1 text-[11px] text-slate-500">Be the first fan to predict the next over and claim #1.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800/90">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-900/90 text-[10px] uppercase tracking-wider text-slate-400">
          <tr>
            <th className="py-2.5 pl-3 pr-2 font-semibold w-10">#</th>
            <th className="py-2.5 px-2 font-semibold">Fan</th>
            {!compact && <th className="py-2.5 px-2 font-semibold text-right hidden sm:table-cell">Exact</th>}
            {!compact && <th className="py-2.5 px-2 font-semibold text-right hidden sm:table-cell">Close</th>}
            <th className="py-2.5 pl-2 pr-3 font-semibold text-right">Pts</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/60">
          {leaderboard.map((row) => {
            const isMe = currentUserId && row.userId === currentUserId;
            return (
              <tr
                key={row.userId}
                className={`transition ${isMe ? 'bg-emerald-500/10' : 'hover:bg-slate-900/40'}`}
              >
                <td className="py-2.5 pl-3 pr-2 font-mono font-bold tabular-nums">
                  {row.rank === 1 ? (
                    <span className="inline-flex items-center text-amber-400" title="Leader">
                      <Crown className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">1</span>
                    </span>
                  ) : row.rank === 2 ? (
                    <span className="text-slate-300">2</span>
                  ) : row.rank === 3 ? (
                    <span className="text-amber-600">3</span>
                  ) : (
                    <span className="text-slate-400">{row.rank}</span>
                  )}
                </td>
                <td className="py-2.5 px-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`font-semibold truncate ${isMe ? 'text-emerald-300' : 'text-slate-100'}`}>
                      {row.name}
                    </span>
                    {isMe && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                        You
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 sm:hidden">
                    {row.exactHits} exact · {row.closeHits} close
                  </div>
                </td>
                {!compact && (
                  <td className="py-2.5 px-2 text-right font-mono text-emerald-400 tabular-nums hidden sm:table-cell">
                    {row.exactHits}
                  </td>
                )}
                {!compact && (
                  <td className="py-2.5 px-2 text-right font-mono text-amber-300 tabular-nums hidden sm:table-cell">
                    {row.closeHits}
                  </td>
                )}
                <td className="py-2.5 pl-2 pr-3 text-right font-mono text-sm font-extrabold text-white tabular-nums">
                  {row.points}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
