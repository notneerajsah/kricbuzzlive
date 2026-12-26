import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardList, Radio, Sparkles, Target, Trophy, CheckCircle2 } from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './api';
import { useMatchSocket } from './hooks/useMatchSocket';
import { Header } from './components/Header';
import { Scoreboard } from './components/Scoreboard';
import { BallEventBanner } from './components/BallEventBanner';
import { LiveFeed } from './components/LiveFeed';
import { ScorecardTab } from './components/ScorecardTab';
import { PredictionsTab } from './components/PredictionsTab';
import { LeaderboardTab } from './components/LeaderboardTab';
import { ChatPanel } from './components/ChatPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { AdminPanel } from './components/AdminPanel';
import { MobileNav, type MobileTab } from './components/MobileNav';
import type { MatchSummary, PredictionScoredToast, User } from './types';

type DesktopTab = 'live' | 'scorecard' | 'predictions' | 'leaderboard' | 'ask';

export function App() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [user, setUser] = useState<User | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [adminOpen, setAdminOpen] = useState(true);
  const [desktopTab, setDesktopTab] = useState<DesktopTab>('live');
  const [mobileTab, setMobileTab] = useState<MobileTab>('live');
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [scoredToast, setScoredToast] = useState<PredictionScoredToast | null>(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const lastSeenChatLenRef = useRef(0);

  // Restore session (and handle social OAuth callback fragment: #oauth_token=... or #auth_error=...)
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
      const params = new URLSearchParams(hash);
      const oauthToken = params.get('oauth_token');
      const oauthError = params.get('auth_error');
      if (oauthToken) {
        setStoredToken(oauthToken);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } else if (oauthError) {
        setAuthError(oauthError);
        setAuthOpen(true);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }

    if (getStoredToken()) {
      api
        .me()
        .then((res) => setUser(res.user))
        .catch(() => setStoredToken(null));
    }
  }, []);

  // Load match list
  useEffect(() => {
    api
      .getMatches()
      .then((res) => setMatches(res.matches))
      .catch(() => undefined);
  }, [selectedMatchId]);

  const handlePredictionScored = useCallback((toast: PredictionScoredToast) => {
    if (toast.points === undefined) return;
    setScoredToast(toast);
    window.setTimeout(() => setScoredToast(null), 5000);
  }, []);

  const {
    status,
    scorecard,
    cachedAt,
    balls,
    chat,
    leaderboard,
    summaries,
    latencyMs,
    viewerCount,
    replayedNotice,
    flashEvent,
  } = useMatchSocket({
    matchId: selectedMatchId,
    currentUserId: user?.id,
    wicketAlertsEnabled,
    soundEnabled,
    onPredictionScored: handlePredictionScored,
  });

  // Track unread chat messages when on another mobile tab
  useEffect(() => {
    if (mobileTab === 'chat') {
      lastSeenChatLenRef.current = chat.length;
      setUnreadChat(0);
    } else if (chat.length > lastSeenChatLenRef.current) {
      setUnreadChat(chat.length - lastSeenChatLenRef.current);
    }
  }, [chat.length, mobileTab]);

  const handleToggleWicketAlerts = async () => {
    if (!wicketAlertsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      setWicketAlertsEnabled(perm === 'granted');
      return;
    }
    setWicketAlertsEnabled((v) => !v);
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
  };

  const activeMatch = matches.find((m) => m.id === selectedMatchId) || null;

  const DESKTOP_TABS: Array<{ id: DesktopTab; label: string; icon: typeof Radio }> = [
    { id: 'live', label: 'Live Feed', icon: Radio },
    { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
    { id: 'predictions', label: 'Predict', icon: Target },
    { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
    { id: 'ask', label: 'Ask AI', icon: Sparkles },
  ];

  return (
    <div className="min-h-dvh flex flex-col pb-20 lg:pb-8">
      <Header
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={(id) => {
          setSelectedMatchId(id);
          lastSeenChatLenRef.current = 0;
          setUnreadChat(0);
        }}
        status={status}
        latencyMs={latencyMs}
        viewerCount={viewerCount}
        replayedNotice={replayedNotice}
        user={user}
        wicketAlertsEnabled={wicketAlertsEnabled}
        soundEnabled={soundEnabled}
        onToggleWicketAlerts={handleToggleWicketAlerts}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
        onToggleAdmin={() => setAdminOpen((v) => !v)}
        adminOpen={adminOpen}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 pt-4 sm:px-5 space-y-4">
        {/* Admin-only simulation controls */}
        {user?.role === 'admin' && adminOpen && <AdminPanel matchId={selectedMatchId} />}

        {/* Major ball event flash banner (FOUR / SIX / WICKET) */}
        <BallEventBanner event={flashEvent} />

        {/* Prediction scored toast */}
        {scoredToast && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-100"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              Over {scoredToast.over} (Inn {scoredToast.innings}) finished at{' '}
              <strong className="font-mono">{scoredToast.actualRuns}</strong> runs ({scoredToast.actualBucket}). You earned{' '}
              <strong className="font-mono text-amber-300">+{scoredToast.points} pts</strong>!
            </span>
          </div>
        )}

        {/* Desktop 2-column command centre | Mobile single column controlled by bottom nav */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Primary Column */}
          <div className="lg:col-span-8 space-y-4">
            {/* Scoreboard always visible on desktop, and on live/scorecard/predict on mobile */}
            <div className={mobileTab === 'chat' || mobileTab === 'ask' ? 'hidden lg:block' : 'block'}>
              <Scoreboard match={activeMatch} scorecard={scorecard} summaries={summaries} cachedAt={cachedAt} status={status} />
            </div>

            {/* Desktop Tabbed Centre */}
            <div className="hidden lg:block stadium-card rounded-2xl overflow-hidden">
              <div
                className="flex items-center gap-1 border-b border-slate-800/80 bg-slate-950/50 px-3 pt-2 overflow-x-auto"
                role="tablist"
                aria-label="Match centre sections"
              >
                {DESKTOP_TABS.map((t) => {
                  const Icon = t.icon;
                  const active = desktopTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setDesktopTab(t.id)}
                      className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                        active
                          ? 'border-emerald-400 text-emerald-300'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <div className="p-4">
                {desktopTab === 'live' && <LiveFeed balls={balls} />}
                {desktopTab === 'scorecard' && <ScorecardTab scorecard={scorecard} />}
                {desktopTab === 'predictions' && (
                  <PredictionsTab
                    matchId={selectedMatchId}
                    scorecard={scorecard}
                    user={user}
                    leaderboard={leaderboard}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                )}
                {desktopTab === 'leaderboard' && (
                  <LeaderboardTab leaderboard={leaderboard} currentUserId={user?.id} />
                )}
                {desktopTab === 'ask' && <AskMatchPanel matchId={selectedMatchId} />}
              </div>
            </div>

            {/* Mobile Active Tab Body */}
            <div className="lg:hidden">
              {mobileTab === 'live' && (
                <div className="stadium-card rounded-2xl p-3.5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                      <Radio className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      Ball-by-ball Commentary
                    </h2>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {balls.length} balls
                    </span>
                  </div>
                  <LiveFeed balls={balls} />
                </div>
              )}
              {mobileTab === 'scorecard' && (
                <div className="stadium-card rounded-2xl p-3.5">
                  <ScorecardTab scorecard={scorecard} />
                </div>
              )}
              {mobileTab === 'predict' && (
                <div className="stadium-card rounded-2xl p-3.5">
                  <PredictionsTab
                    matchId={selectedMatchId}
                    scorecard={scorecard}
                    user={user}
                    leaderboard={leaderboard}
                    onRequireAuth={() => setAuthOpen(true)}
                  />
                </div>
              )}
              {mobileTab === 'chat' && (
                <ChatPanel
                  matchId={selectedMatchId}
                  messages={chat}
                  user={user}
                  onRequireAuth={() => setAuthOpen(true)}
                />
              )}
              {mobileTab === 'ask' && (
                <div className="stadium-card rounded-2xl p-3.5">
                  <AskMatchPanel matchId={selectedMatchId} />
                </div>
              )}
            </div>
          </div>

          {/* Right Sticky Sidebar (Desktop) */}
          <aside className="hidden lg:flex lg:col-span-4 flex-col gap-4 sticky top-20">
            <AskMatchPanel matchId={selectedMatchId} compact />
            <ChatPanel
              matchId={selectedMatchId}
              messages={chat}
              user={user}
              onRequireAuth={() => setAuthOpen(true)}
            />
          </aside>
        </div>
      </main>

      <MobileNav active={mobileTab} onChange={setMobileTab} unreadChat={unreadChat} />

      <AuthModal
        open={authOpen}
        initialError={authError}
        onClose={() => {
          setAuthOpen(false);
          setAuthError(null);
        }}
        onSuccess={(u) => {
          setUser(u);
          setAuthError(null);
        }}
      />
    </div>
  );
}
