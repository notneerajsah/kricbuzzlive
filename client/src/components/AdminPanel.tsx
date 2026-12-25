import { useState } from 'react';
import { FastForward, Pause, Play, RotateCcw, Shield } from 'lucide-react';
import { api, ApiError } from '../api';

interface AdminPanelProps {
  matchId: string;
}

export function AdminPanel({ matchId }: AdminPanelProps) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const runAction = async (
    body: { action?: 'step' | 'start' | 'stop' | 'reset'; outcome?: string; count?: number },
    label: string
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.simulate(matchId, body);
      setFeedback(label);
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Admin action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/35 bg-amber-500/8 p-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
        <Shield className="h-4 w-4" aria-hidden="true" />
        <span>Admin Simulator</span>
        {feedback && <span className="font-normal text-amber-200/80 ml-1">· {feedback}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction({ action: 'step' }, 'Bowled 1 ball')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:border-emerald-400 cursor-pointer disabled:opacity-50"
        >
          <FastForward className="h-3 w-3" /> +1 Ball
        </button>
        {['4', '6', 'W', 'WD'].map((o) => (
          <button
            key={o}
            type="button"
            disabled={busy}
            onClick={() => runAction({ outcome: o }, `Bowled ${o}`)}
            className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
              o === 'W'
                ? 'border-rose-500/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                : o === '6'
                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            {o}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction({ action: 'stop' }, 'Auto-sim paused')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
          title="Pause simulator"
        >
          <Pause className="h-3 w-3" /> Pause
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction({ action: 'start' }, 'Auto-sim resumed')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:text-emerald-300 cursor-pointer disabled:opacity-50"
          title="Resume simulator"
        >
          <Play className="h-3 w-3" /> Run
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => runAction({ action: 'reset' }, 'Started new match cycle')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:text-sky-300 cursor-pointer disabled:opacity-50"
          title="Reset match cycle"
        >
          <RotateCcw className="h-3 w-3" /> New Match
        </button>
      </div>
    </div>
  );
}
