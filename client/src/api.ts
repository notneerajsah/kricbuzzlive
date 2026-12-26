import type {
  AskResponse,
  BallEvent,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchSummary,
  OAuthProviderInfo,
  PredictionBucket,
  PredictionRecord,
  Scorecard,
  User,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const SCORECARD_CACHE_PREFIX = 'krikbuzz_offline_sc_';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public payload?: Record<string, unknown>
  ) {
    super(message);
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function saveOfflineScorecard(matchId: string, scorecard: Scorecard): void {
  try {
    localStorage.setItem(
      `${SCORECARD_CACHE_PREFIX}${matchId}`,
      JSON.stringify({ savedAt: Date.now(), scorecard })
    );
  } catch {
    // ignore
  }
}

export function loadOfflineScorecard(matchId: string): { savedAt: number; scorecard: Scorecard } | null {
  try {
    const raw = localStorage.getItem(`${SCORECARD_CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { savedAt: number; scorecard: Scorecard };
  } catch {
    return null;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      data
    );
  }
  return data as T;
}

export const api = {
  health: () => request<{ status: string; llmProvider: string; pubsubMode: string; wsClients: number; simulatorRunning: boolean }>('/api/health'),

  signup: (input: { name: string; email: string; password: string }) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  login: (input: { email: string; password: string }) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  me: () => request<{ user: User }>('/api/auth/me'),

  getAuthProviders: () => request<{ providers: OAuthProviderInfo[] }>('/api/auth/providers'),

  getMatches: () => request<{ matches: MatchSummary[] }>('/api/matches'),

  getMatch: (id: string) =>
    request<{ match: MatchSummary; scorecard: Scorecard; summaries: InningsSummaryRecord[] }>(
      `/api/matches/${encodeURIComponent(id)}`
    ),

  getBalls: (id: string, since = 0) =>
    request<{ balls: BallEvent[]; lastSeq: number; cycle: number }>(
      `/api/matches/${encodeURIComponent(id)}/balls?since=${since}`
    ),

  submitPrediction: (id: string, body: { innings: 1 | 2; over: number; bucket: PredictionBucket }) =>
    request<{ prediction: PredictionRecord }>(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getMyPredictions: (id: string) =>
    request<{ predictions: PredictionRecord[]; cycle: number }>(
      `/api/matches/${encodeURIComponent(id)}/predictions/me`
    ),

  getLeaderboard: (id: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${encodeURIComponent(id)}/leaderboard`),

  getChat: (id: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat?limit=50`),

  sendChat: (id: string, text: string) =>
    request<{ message: ChatMessage; rateLimitRemaining: number }>(
      `/api/matches/${encodeURIComponent(id)}/chat`,
      { method: 'POST', body: JSON.stringify({ text }) }
    ),

  askMatch: (id: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulate: (
    id: string,
    body: { action?: 'step' | 'start' | 'stop' | 'reset'; outcome?: string; count?: number }
  ) =>
    request<{ ok: boolean; ball?: BallEvent | null; scorecard?: Scorecard; running?: boolean }>(
      `/api/matches/${encodeURIComponent(id)}/simulate`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
};
