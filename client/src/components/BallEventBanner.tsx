import type { BallFlashEvent } from '../hooks/useMatchSocket';

interface BallEventBannerProps {
  event: BallFlashEvent | null;
}

export function BallEventBanner({ event }: BallEventBannerProps) {
  if (!event) return null;

  const palette =
    event.kind === 'wicket'
      ? 'from-rose-600/95 via-rose-500/95 to-red-700/95 border-rose-300/60 shadow-rose-950/70'
      : event.kind === 'six'
        ? 'from-amber-500/95 via-amber-400/95 to-orange-500/95 border-amber-200/70 text-slate-950 shadow-amber-950/70'
        : 'from-emerald-600/95 via-emerald-500/95 to-teal-500/95 border-emerald-200/60 text-slate-950 shadow-emerald-950/70';

  return (
    <div
      key={event.id}
      role={event.kind === 'wicket' ? 'alert' : 'status'}
      aria-live={event.kind === 'wicket' ? 'assertive' : 'polite'}
      className={`animate-flash-banner rounded-xl border bg-gradient-to-r px-4 py-2.5 shadow-xl flex items-center justify-between gap-3 ${palette}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-mono text-lg sm:text-xl font-black tracking-tight shrink-0">{event.label}</span>
        <span className="text-xs sm:text-sm font-semibold truncate opacity-95">{event.detail}</span>
      </div>
      <span className="text-[10px] font-bold uppercase tracking-widest opacity-80 shrink-0 hidden sm:inline">
        LIVE EVENT
      </span>
    </div>
  );
}
