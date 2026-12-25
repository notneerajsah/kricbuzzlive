import { useState } from 'react';
import type { InningsScorecard, Scorecard } from '../types';

interface ScorecardTabProps {
  scorecard: Scorecard | null;
}

function InningsTable({ inn }: { inn: InningsScorecard }) {
  return (
    <div className="space-y-4">
      {/* Summary Header */}
      <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
        <div>
          <h3 className="text-sm font-bold text-white">{inn.battingTeam} Innings</h3>
          <p className="text-xs text-slate-400">vs {inn.bowlingTeam}</p>
        </div>
        <div className="text-right font-mono tabular-nums">
          <div className="text-lg font-extrabold text-white">
            {inn.runs}/{inn.wickets}
          </div>
          <div className="text-xs text-slate-400">
            {inn.overs} ov · RR {inn.runRate.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Batting Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/90">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900/90 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2.5 pl-3 pr-2 font-semibold">Batter</th>
              <th className="py-2.5 px-2 font-semibold text-right">R</th>
              <th className="py-2.5 px-2 font-semibold text-right">B</th>
              <th className="py-2.5 px-2 font-semibold text-right hidden sm:table-cell">4s</th>
              <th className="py-2.5 px-2 font-semibold text-right hidden sm:table-cell">6s</th>
              <th className="py-2.5 pl-2 pr-3 font-semibold text-right">SR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {inn.batters.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-500">
                  No batting entries yet.
                </td>
              </tr>
            ) : (
              inn.batters.map((b) => (
                <tr key={b.name} className="hover:bg-slate-900/40 transition">
                  <td className="py-2.5 pl-3 pr-2">
                    <div className={`font-semibold ${b.out ? 'text-slate-300' : 'text-white'}`}>
                      {b.name}
                      {!b.out && !inn.completed && <span className="ml-1 text-emerald-400">*</span>}
                    </div>
                    <div className="text-[11px] text-slate-400">{b.dismissalText}</div>
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-bold text-white tabular-nums">{b.runs}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums">{b.balls}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums hidden sm:table-cell">{b.fours}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-amber-300/90 tabular-nums hidden sm:table-cell">{b.sixes}</td>
                  <td className="py-2.5 pl-2 pr-3 text-right font-mono text-slate-300 tabular-nums">{b.strikeRate.toFixed(1)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-400">
          <span>Extras</span>
          <span className="font-mono tabular-nums text-slate-200">
            <strong>{inn.extras.total}</strong>{' '}
            <span className="text-slate-400">
              (wd {inn.extras.wide}, nb {inn.extras.noball}, b {inn.extras.bye}, lb {inn.extras.legbye})
            </span>
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/90">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900/90 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="py-2.5 pl-3 pr-2 font-semibold">Bowler</th>
              <th className="py-2.5 px-2 font-semibold text-right">O</th>
              <th className="py-2.5 px-2 font-semibold text-right hidden sm:table-cell">M</th>
              <th className="py-2.5 px-2 font-semibold text-right">R</th>
              <th className="py-2.5 px-2 font-semibold text-right">W</th>
              <th className="py-2.5 pl-2 pr-3 font-semibold text-right">ECON</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {inn.bowlers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-500">
                  No bowling figures yet.
                </td>
              </tr>
            ) : (
              inn.bowlers.map((bw) => (
                <tr key={bw.name} className="hover:bg-slate-900/40 transition">
                  <td className="py-2.5 pl-3 pr-2 font-semibold text-slate-200">{bw.name}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-300 tabular-nums">{bw.overs}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-400 tabular-nums hidden sm:table-cell">{bw.maidens}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-300 tabular-nums">{bw.runs}</td>
                  <td className="py-2.5 px-2 text-right font-mono font-bold text-amber-300 tabular-nums">{bw.wickets}</td>
                  <td className="py-2.5 pl-2 pr-3 text-right font-mono text-slate-300 tabular-nums">{bw.economy.toFixed(2)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Fall of Wickets */}
      {inn.fallOfWickets.length > 0 && (
        <div className="rounded-xl border border-slate-800/90 bg-slate-950/50 p-3">
          <h4 className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-2">Fall of Wickets</h4>
          <div className="flex flex-wrap gap-2">
            {inn.fallOfWickets.map((f) => (
              <span
                key={`${f.wicketNumber}-${f.batter}`}
                className="rounded-lg border border-rose-500/25 bg-rose-500/8 px-2.5 py-1 text-[11px] text-slate-200 font-mono tabular-nums"
              >
                <strong className="text-rose-300">
                  {f.wicketNumber}-{f.runs}
                </strong>{' '}
                <span className="font-sans text-slate-300">{f.batter}</span>{' '}
                <span className="text-slate-500">({f.overs})</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ScorecardTab({ scorecard }: ScorecardTabProps) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(scorecard?.innings2 ? 2 : 1);

  if (!scorecard) {
    return <div className="py-12 text-center text-sm text-slate-500">Scorecard loading...</div>;
  }

  const activeInn =
    selectedInnings === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;

  return (
    <div className="space-y-4">
      {scorecard.innings2 && (
        <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/80 p-1" role="tablist" aria-label="Innings selector">
          <button
            type="button"
            role="tab"
            aria-selected={activeInn.innings === 1}
            onClick={() => setSelectedInnings(1)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeInn.innings === 1
                ? 'bg-emerald-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {scorecard.innings1.battingTeamShort} ({scorecard.innings1.runs}/{scorecard.innings1.wickets})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeInn.innings === 2}
            onClick={() => setSelectedInnings(2)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeInn.innings === 2
                ? 'bg-emerald-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {scorecard.innings2.battingTeamShort} ({scorecard.innings2.runs}/{scorecard.innings2.wickets})
          </button>
        </div>
      )}

      <InningsTable inn={activeInn} />
    </div>
  );
}
