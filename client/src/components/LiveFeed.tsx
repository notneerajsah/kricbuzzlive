import { Radio, Sparkles } from 'lucide-react';
import type { BallEvent } from '../types';

interface LiveFeedProps {
  balls: BallEvent[];
}

function outcomeBadge(ball: BallEvent): { label: string; cls: string } {
  if (ball.wicket) return { label: 'W', cls: 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-900' };
  if (ball.runsBat === 6) return { label: '6', cls: 'bg-amber-400 text-slate-950 border-amber-300 font-black' };
  if (ball.runsBat === 4) return { label: '4', cls: 'bg-emerald-500 text-slate-950 border-emerald-400 font-black' };
  if (ball.extraType === 'wide') return { label: 'WD', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  if (ball.extraType === 'noball') return { label: 'NB', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  if (ball.extraType === 'bye') return { label: `B${ball.runsExtras}`, cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' };
  if (ball.extraType === 'legbye') return { label: `LB${ball.runsExtras}`, cls: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' };
  if (ball.runsTotal === 0) return { label: '•', cls: 'bg-slate-800 text-slate-400 border-slate-700' };
  return { label: String(ball.runsBat), cls: 'bg-slate-800 text-slate-100 border-slate-600/80' };
}

export function LiveFeed({ balls }: LiveFeedProps) {
  if (balls.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 px-6 py-12 text-center">
        <Radio className="mx-auto h-8 w-8 text-slate-600 mb-2" aria-hidden="true" />
        <p className="text-sm font-semibold text-slate-300">Waiting for the next delivery</p>
        <p className="mt-1 text-xs text-slate-500">Ball-by-ball commentary appears here in real time.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2" aria-live="polite" aria-label="Ball-by-ball commentary">
      {balls.map((ball) => {
        const badge = outcomeBadge(ball);
        const overBallLabel = `${ball.over - 1}.${ball.ballInOver}`;
        return (
          <article
            key={ball.seq}
            className={`animate-ball-in flex items-start gap-3 rounded-xl border p-3 transition ${
              ball.wicket
                ? 'border-rose-500/35 bg-rose-500/8'
                : ball.runsBat === 6
                  ? 'border-amber-500/35 bg-amber-500/6'
                  : ball.runsBat === 4
                    ? 'border-emerald-500/30 bg-emerald-500/6'
                    : 'border-slate-800/80 bg-slate-900/50'
            }`}
          >
            {/* Over + outcome pill */}
            <div className="flex flex-col items-center gap-1 shrink-0 w-10">
              <span className="font-mono text-[11px] font-bold text-slate-400 tabular-nums">{overBallLabel}</span>
              <span
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums ${badge.cls}`}
              >
                {badge.label}
              </span>
            </div>

            {/* Details & AI commentary */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-200">
                  {ball.bowler} <span className="text-slate-400">to</span> {ball.striker}
                </div>
                <div className="flex items-center gap-1.5">
                  {ball.replayed && (
                    <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                      REPLAYED
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-slate-400 tabular-nums">#{ball.seq}</span>
                </div>
              </div>

              <p className="mt-1 text-xs sm:text-sm leading-relaxed text-slate-200">
                {ball.commentary ? (
                  ball.commentary
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-slate-400 italic">
                    <Sparkles className="h-3 w-3 animate-pulse text-sky-400" aria-hidden="true" />
                    Generating grounded AI commentary...
                  </span>
                )}
              </p>

              <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-400">
                <span className="uppercase tracking-wider">Inn {ball.innings}</span>
                {ball.commentarySource === 'llm' && (
                  <span className="text-sky-400 font-semibold">AI Commentary</span>
                )}
                {ball.commentarySource === 'grounded-fallback' && (
                  <span className="text-emerald-400/80 font-medium">Verified Feed</span>
                )}
                <span className="ml-auto font-mono tabular-nums">
                  {new Date(ball.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
