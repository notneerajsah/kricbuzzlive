import { Bell, BellOff, LogIn, LogOut, Shield, Users, Volume2, VolumeX, Wifi, WifiOff, RefreshCw } from 'lucide-react';
import type { ConnectionState } from '../hooks/useMatchSocket';
import type { MatchSummary, User } from '../types';

interface HeaderProps {
  matches: MatchSummary[];
  selectedMatchId: string;
  onSelectMatch: (id: string) => void;
  status: ConnectionState;
  latencyMs: number | null;
  viewerCount: number;
  replayedNotice: number;
  user: User | null;
  wicketAlertsEnabled: boolean;
  soundEnabled: boolean;
  onToggleWicketAlerts: () => void;
  onToggleSound: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onToggleAdmin: () => void;
  adminOpen: boolean;
}

export function Header({
  matches,
  selectedMatchId,
  onSelectMatch,
  status,
  latencyMs,
  viewerCount,
  replayedNotice,
  user,
  wicketAlertsEnabled,
  soundEnabled,
  onToggleWicketAlerts,
  onToggleSound,
  onOpenAuth,
  onLogout,
  onToggleAdmin,
  adminOpen,
}: HeaderProps) {
  const statusPill = () => {
    if (status === 'live') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-emerald-300 border border-emerald-500/30">
          <span className="h-2 w-2 rounded-full bg-emerald-400 live-dot" aria-hidden="true" />
          LIVE{latencyMs !== null ? <span className="hidden sm:inline font-mono text-emerald-400/80 tabular-nums">{latencyMs}ms</span> : null}
        </span>
      );
    }
    if (status === 'syncing' || status === 'connecting') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-amber-300 border border-amber-500/30">
          <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
          SYNC
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-rose-300 border border-rose-500/30">
        <WifiOff className="h-3 w-3" aria-hidden="true" />
        OFFLINE
      </span>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#070b14]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
        {/* Brand + Match Selector */}
        <div className="flex items-center gap-2.5 min-w-0">
          <a href="/" className="flex items-center gap-2 shrink-0 group" aria-label="Krikbuzz Live Home">
            <img src="/icon.svg" alt="" width={32} height={32} className="h-8 w-8 rounded-lg shadow-md shadow-emerald-950/50" />
            <div className="leading-none">
              <div className="text-sm font-extrabold tracking-tight text-white flex items-center">
                KRIK<span className="text-emerald-400">BUZZ</span>
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400 hidden sm:block">
                Live Centre
              </div>
            </div>
          </a>

          {matches.length > 0 && (
            <div className="relative ml-1 hidden md:block">
              <label htmlFor="match-select" className="sr-only">Select match</label>
              <select
                id="match-select"
                value={selectedMatchId}
                onChange={(e) => onSelectMatch(e.target.value)}
                className="rounded-lg border border-slate-700/80 bg-slate-900/90 py-1.5 pl-3 pr-8 text-xs font-medium text-slate-200 hover:border-slate-600 transition cursor-pointer"
              >
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.teamA.shortName} vs {m.teamB.shortName} · {m.status === 'live' ? 'LIVE' : m.status === 'upcoming' ? 'UPCOMING' : 'FINAL'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {statusPill()}

          {replayedNotice > 0 && (
            <span
              className="hidden sm:inline-flex items-center gap-1 rounded-full bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 text-[11px] font-medium text-sky-300"
              role="status"
            >
              <Wifi className="h-3 w-3" aria-hidden="true" />
              Caught up {replayedNotice} {replayedNotice === 1 ? 'ball' : 'balls'}
            </span>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span
            className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-400 tabular-nums"
            title="Live connected viewers"
          >
            <Users className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            {viewerCount}
          </span>

          <button
            type="button"
            onClick={onToggleWicketAlerts}
            title={wicketAlertsEnabled ? 'Disable wicket notifications' : 'Enable wicket push notifications'}
            aria-label={wicketAlertsEnabled ? 'Disable wicket notifications' : 'Enable wicket push notifications'}
            aria-pressed={wicketAlertsEnabled}
            className={`rounded-lg p-2 border transition cursor-pointer ${
              wicketAlertsEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            {wicketAlertsEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute sound cues' : 'Enable sound cues for wickets and sixes'}
            aria-label={soundEnabled ? 'Mute sound cues' : 'Enable sound cues'}
            aria-pressed={soundEnabled}
            className={`hidden sm:inline-flex rounded-lg p-2 border transition cursor-pointer ${
              soundEnabled
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200 hover:border-slate-700'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={onToggleAdmin}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                adminOpen
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
              aria-pressed={adminOpen}
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Admin</span>
            </button>
          )}

          {user ? (
            <div className="flex items-center gap-1.5 pl-1">
              {user.avatarUrl && (
                <img
                  src={user.avatarUrl}
                  alt=""
                  width={28}
                  height={28}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded-full border border-emerald-500/40 object-cover hidden sm:block"
                />
              )}
              <div className="hidden sm:flex flex-col items-end leading-tight">
                <span className="text-xs font-semibold text-slate-100 max-w-[110px] truncate">{user.name}</span>
                <span className="text-[10px] uppercase tracking-wider text-emerald-400">{user.role}</span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                title="Log out"
                aria-label="Log out"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-slate-300 hover:text-rose-300 hover:border-rose-500/30 transition cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition shadow-sm shadow-emerald-950 cursor-pointer"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Sign in
            </button>
          )}
        </div>
      </div>

      {/* Compact mobile match switcher (reserved height prevents CLS) */}
      <div className="flex md:hidden gap-1.5 px-3 pb-2 min-h-[34px] items-center overflow-x-auto custom-scroll">
        {matches.length === 0 ? (
          <div className="h-6 w-28 rounded-full bg-slate-800/70 animate-pulse" aria-hidden="true" />
        ) : (
          matches.map((m) => {
            const active = m.id === selectedMatchId;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold border transition cursor-pointer ${
                  active
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-300'
                }`}
              >
                {m.teamA.shortName} vs {m.teamB.shortName}
                {m.status === 'live' && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />}
              </button>
            );
          })
        )}
      </div>
    </header>
  );
}
