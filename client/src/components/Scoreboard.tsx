import { Flame, MapPin, Sparkles, Trophy, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../hooks/useMatchSocket';
import type { InningsSummaryRecord, MatchSummary, Scorecard } from '../types';

interface ScoreboardProps {
  match: MatchSummary | null;
  scorecard: Scorecard | null;
  summaries: InningsSummaryRecord[];
  cachedAt: number | null;
  status: ConnectionState;
}

function ballChipStyle(token: string): string {
  if (token === 'W') return 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-950';
  if (token === '6') return 'bg-amber-400 text-slate-950 border-amber-300 font-extrabold shadow-sm shadow-amber-950';
  if (token === '4') return 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold';
  if (token.startsWith('WD') || token.startsWith('NB')) return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  if (token === '0') return 'bg-slate-800/90 text-slate-400 border-slate-700';
  return 'bg-slate-800 text-slate-100 border-slate-600/70';
}

function TeamBadge({ shortName, color }: { shortName: string; color?: string }) {
  return (
    <div
      className="flex h-10 w-10 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl text-xs sm:text-sm font-extrabold tracking-tight text-white shadow-inner border border-white/15"
      style={{ backgroundColor: color || '#1e293b' }}
      aria-hidden="true"
    >
      {shortName}
    </div>
  );
}

export function Scoreboard({ match, scorecard, summaries, cachedAt, status }: ScoreboardProps) {
  if (!scorecard) {
    return (
      <section className="stadium-card rounded-2xl p-5 min-h-[268px] animate-pulse" aria-busy="true" aria-label="Loading scoreboard">
        <div className="h-4 w-48 rounded bg-slate-800 mb-4" />
        <div className="flex items-center justify-between">
          <div className="h-12 w-36 rounded bg-slate-800" />
          <div className="h-10 w-24 rounded bg-slate-800" />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="h-14 rounded-xl bg-slate-800/70" />
          <div className="h-14 rounded-xl bg-slate-800/70" />
        </div>
      </section>
    );
  }

  const battingColor =
    match?.teamA.shortName === scorecard.battingTeamShort
      ? match.teamA.color
      : match?.teamB.color || '#1d4ed8';
  const bowlingColor =
    match?.teamA.shortName === scorecard.bowlingTeamShort
      ? match.teamA.color
      : match?.teamB.color || '#eab308';

  const chaseProgress =
    scorecard.target && scorecard.target > 0
      ? Math.min(100, Math.round((scorecard.runs / scorecard.target) * 100))
      : null;

  const latestSummary = summaries.length > 0 ? summaries[summaries.length - 1] : null;

  return (
    <section
      className="stadium-card rounded-2xl overflow-hidden"
      aria-label="Live scoreboard"
    >
      {/* Top strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/50 px-4 py-2 text-[11px] text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-slate-200 truncate">{match?.series || 'Champions T20 Series'}</span>
          <span className="text-slate-400">•</span>
          <span className="hidden sm:inline-flex items-center gap-1 truncate">
            <MapPin className="h-3 w-3 text-slate-400" aria-hidden="true" />
            {match?.venue || 'Wankhede Stadium, Mumbai'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded bg-slate-800/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300 tabular-nums">
            Match #{scorecard.cycle} · Seq {scorecard.lastSeq}
          </span>
        </div>
      </div>

      {/* Offline cached notice (only when genuinely offline, never on initial connect) */}
      {cachedAt !== null && status === 'offline' && (
        <div className="flex items-center gap-2 bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-xs text-amber-200" role="status">
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Offline mode — showing cached scorecard from {new Date(cachedAt).toLocaleTimeString()}</span>
        </div>
      )}

      {/* Main score area */}
      <div className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          {/* Active Batting Team */}
          <div className="flex items-center gap-3 min-w-0">
            <TeamBadge shortName={scorecard.battingTeamShort} color={battingColor} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-bold text-white truncate">{scorecard.battingTeam}</span>
                <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                  {scorecard.status === 'completed'
                    ? 'Final'
                    : scorecard.status === 'innings_break'
                      ? 'Break'
                      : scorecard.status === 'upcoming'
                        ? 'Upcoming'
                        : `Inn ${scorecard.currentInnings}`}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2.5 flex-wrap">
                <span className="font-mono text-3xl sm:text-5xl font-extrabold tracking-tight text-white tabular-nums leading-none">
                  {scorecard.runs}/{scorecard.wickets}
                </span>
                <span className="font-mono text-sm sm:text-lg font-semibold text-slate-300 tabular-nums">
                  ({scorecard.overs} ov)
                </span>
              </div>
            </div>
          </div>

          {/* Right metrics + Innings 1 badge */}
          <div className="text-right shrink-0 space-y-1.5">
            <div className="flex items-center justify-end gap-2">
              <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-1">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">CRR</div>
                <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {scorecard.runRate.toFixed(2)}
                </div>
              </div>
              {scorecard.requiredRunRate !== null && scorecard.status === 'live' && (
                <div className="rounded-lg bg-slate-900/90 border border-amber-500/25 px-2.5 py-1">
                  <div className="text-[9px] font-semibold uppercase tracking-wider text-amber-400/80">RRR</div>
                  <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                    {scorecard.requiredRunRate.toFixed(2)}
                  </div>
                </div>
              )}
            </div>

            {scorecard.innings2 && (
              <div className="flex items-center justify-end gap-1.5 text-xs text-slate-400">
                <TeamBadge shortName={scorecard.innings1.battingTeamShort} color={bowlingColor} />
                <div className="text-left leading-tight">
                  <div className="font-semibold text-slate-300">{scorecard.innings1.battingTeamShort}</div>
                  <div className="font-mono text-xs text-slate-400 tabular-nums">
                    {scorecard.innings1.runs}/{scorecard.innings1.wickets} ({scorecard.innings1.overs})
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Equation / Result / Toss line */}
        <div className="mt-3.5">
          {scorecard.resultText ? (
            <div className="inline-flex items-center gap-2 rounded-lg bg-amber-500/15 border border-amber-500/35 px-3 py-1.5 text-xs sm:text-sm font-bold text-amber-200">
              <Trophy className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>{scorecard.resultText}</span>
            </div>
          ) : scorecard.target !== null && scorecard.status === 'live' ? (
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-sky-300">
                  Target <strong className="font-mono text-white tabular-nums">{scorecard.target}</strong> · Need{' '}
                  <strong className="font-mono text-amber-300 tabular-nums">{scorecard.requiredRuns}</strong> off{' '}
                  <strong className="font-mono text-white tabular-nums">{scorecard.ballsRemaining}</strong> balls
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">{chaseProgress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-emerald-500 via-sky-400 to-amber-400 transition-transform duration-500"
                  style={{ transform: `scaleX(${(chaseProgress ?? 0) / 100})` }}
                />
              </div>
            </div>
          ) : scorecard.status === 'innings_break' ? (
            <p className="text-xs sm:text-sm font-semibold text-sky-300">
              Innings Break · {scorecard.bowlingTeam} need{' '}
              <span className="font-mono text-white tabular-nums">{scorecard.innings1.runs + 1}</span> runs to win
            </p>
          ) : (
            <p className="text-xs text-slate-400">{match?.toss || `${scorecard.battingTeam} batting first`}</p>
          )}
        </div>

        {/* Batters & Bowler strip */}
        {scorecard.status !== 'upcoming' && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Active batters */}
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/55 px-3 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                <span>Batting</span>
                <span className="font-mono tabular-nums">
                  P&apos;ship {scorecard.partnership.runs} ({scorecard.partnership.balls})
                </span>
              </div>
              {[scorecard.striker, scorecard.nonStriker].map((b, idx) =>
                b ? (
                  <div key={b.name} className="flex items-center justify-between py-0.5 text-xs sm:text-sm">
                    <span className={`truncate flex items-center gap-1.5 ${idx === 0 ? 'font-bold text-white' : 'text-slate-300'}`}>
                      {idx === 0 && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />}
                      <span className="truncate">{b.name}{idx === 0 ? '*' : ''}</span>
                    </span>
                    <span className="font-mono text-xs tabular-nums shrink-0 ml-2">
                      <span className={idx === 0 ? 'text-white font-bold' : 'text-slate-200 font-semibold'}>{b.runs}</span>
                      <span className="text-slate-400"> ({b.balls})</span>
                      <span className="hidden sm:inline text-slate-400 ml-2">SR {b.strikeRate.toFixed(0)}</span>
                    </span>
                  </div>
                ) : null
              )}
              {!scorecard.striker && !scorecard.nonStriker && (
                <p className="text-xs text-slate-400 py-1">Innings complete</p>
              )}
            </div>

            {/* Bowler + This Over */}
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/55 px-3 py-2.5 flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  <span>Bowler</span>
                  <span className="font-mono tabular-nums">This Over: {scorecard.thisOverRuns}</span>
                </div>
                {scorecard.currentBowler ? (
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <span className="font-semibold text-white truncate">{scorecard.currentBowler.name}</span>
                    <span className="font-mono text-xs tabular-nums shrink-0 ml-2">
                      <span className="font-bold text-amber-300">
                        {scorecard.currentBowler.wickets}/{scorecard.currentBowler.runs}
                      </span>
                      <span className="text-slate-300"> ({scorecard.currentBowler.overs})</span>
                      <span className="hidden sm:inline text-slate-400 ml-2">E {scorecard.currentBowler.economy.toFixed(1)}</span>
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">—</p>
                )}
              </div>

              {/* This over pills */}
              <div className="flex items-center gap-1.5 flex-wrap" aria-label={`This over: ${scorecard.thisOver.join(', ')}`}>
                {scorecard.thisOver.length === 0 ? (
                  <span className="text-[11px] text-slate-400">New over starting...</span>
                ) : (
                  scorecard.thisOver.map((tok, i) => (
                    <span
                      key={`${scorecard.currentOver}-${i}`}
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 font-mono text-[11px] font-bold tabular-nums ${ballChipStyle(tok)}`}
                    >
                      {tok}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* G2: AI Innings Summary Card */}
        {latestSummary && (
          <div className="mt-3.5 rounded-xl border border-sky-500/30 bg-sky-500/8 p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Innings {latestSummary.innings} AI Summary
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400/70">
                {latestSummary.source === 'llm' ? 'LLM Verified' : 'Grounded'}
              </span>
            </div>
            <p className="text-xs sm:text-sm font-medium text-slate-100 mb-2">{latestSummary.summaryText}</p>
            <ul className="space-y-1">
              {latestSummary.highlights.map((h, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-slate-300">
                  <Flame className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
