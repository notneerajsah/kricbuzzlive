import { Router } from 'express';
import { config } from './config.js';
import {
  createAuthMiddleware,
  hashPassword,
  signToken,
  toPublicUser,
  verifyOAuthState,
  verifyPassword,
} from './auth.js';
import {
  buildOAuthRedirectUrl,
  exchangeOAuthCode,
  isOAuthProvider,
  isProviderEnabled,
  listOAuthProviders,
} from './oauth.js';
import { buildFactSheet, computeScorecard, getMaxReplayBalls } from './cricket.js';
import { askTheMatch, getBackgroundLLMStats, moderateChatMessage } from './ai.js';
import { isValidBucket } from './predictions.js';
import { HybridRateLimiter } from './ratelimit.js';
import type { AskResult } from './ai.js';
import type { KrikbuzzDB } from './db.js';
import type { MatchPubSub } from './pubsub.js';
import type { MatchSimulator, SimulateOptions } from './simulator.js';
import type { MatchWebSocketHub } from './ws.js';

export interface RouteDeps {
  db: KrikbuzzDB;
  pubsub: MatchPubSub;
  simulator: MatchSimulator;
  wsHub: MatchWebSocketHub;
}

export function createApiRouter({ db, pubsub, simulator, wsHub }: RouteDeps): Router {
  const router = Router();
  const { requireAuth, optionalAuth, requireAdmin } = createAuthMiddleware(db);
  const paramId = (val: string | string[] | undefined): string =>
    Array.isArray(val) ? val[0] || '' : val || '';
  const chatLimiter = new HybridRateLimiter(
    'chat',
    config.chatRateLimitMax,
    config.chatRateLimitWindowMs,
    () => pubsub.getRedisClient()
  );
  const askLimiter = new HybridRateLimiter(
    'ask',
    20,
    60_000,
    () => pubsub.getRedisClient()
  );
  // Bounded per-ball cache for Ask the Match so 10k fans asking the same question hit the LLM once
  const askCache = new Map<string, AskResult>();
  const ASK_CACHE_MAX = 500;

  // Required contract: GET /api/health
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      instanceId: config.instanceId,
      database: db.getMode(),
      pubsubMode: pubsub.mode,
      llmProvider: config.llm.provider,
      llmCommentaryMode: config.llmCommentaryMode,
      llmCommentaryPerOver: config.llmCommentaryPerOver,
      llmBackgroundUsage: getBackgroundLLMStats(),
      wsClients: wsHub.getClientCount(),
      simulatorRunning: simulator.isRunning(),
      ts: Date.now(),
    });
  });

  // ---- Auth (M1) ----
  router.post('/auth/signup', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (!name || name.length < 2 || name.length > 60) {
      res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
      return;
    }

    const existing = db.getUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Never allow client-specified role on signup; server always assigns 'fan'
    const user = db.createUser({
      email,
      name,
      passwordHash: hashPassword(password),
      role: 'fan',
    });
    await db.flushCloud();
    const token = signToken(user);
    res.status(201).json({ token, user: toPublicUser(user) });
  });

  router.post('/auth/login', (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = db.getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signToken(user);
    res.json({ token, user: toPublicUser(user) });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ---- Social OAuth 2.0 (Google, Facebook, GitHub) ----
  router.get('/auth/providers', (_req, res) => {
    res.json({ providers: listOAuthProviders() });
  });

  router.get('/auth/oauth/:provider', (req, res) => {
    const provider = paramId(req.params.provider).toLowerCase();
    if (!isOAuthProvider(provider)) {
      res.status(404).json({ error: `Unsupported OAuth provider '${provider}'.` });
      return;
    }
    if (!isProviderEnabled(provider)) {
      const msg = `${provider} login is not configured yet. Add its client ID & secret environment variables on the server.`;
      if (String(req.headers.accept || '').includes('text/html')) {
        res.redirect(`/#auth_error=${encodeURIComponent(msg)}`);
        return;
      }
      res.status(501).json({ error: msg, provider, enabled: false });
      return;
    }
    res.redirect(buildOAuthRedirectUrl(provider, req));
  });

  router.get('/auth/oauth/:provider/callback', async (req, res) => {
    const provider = paramId(req.params.provider).toLowerCase();
    if (!isOAuthProvider(provider)) {
      res.redirect(`/#auth_error=${encodeURIComponent('Unsupported login provider.')}`);
      return;
    }
    if (req.query.error) {
      const desc = typeof req.query.error_description === 'string'
        ? req.query.error_description
        : 'Social login was cancelled.';
      res.redirect(`/#auth_error=${encodeURIComponent(desc)}`);
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state || !verifyOAuthState(state, provider)) {
      res.status(400).redirect(`/#auth_error=${encodeURIComponent('Invalid or expired login state. Please try again.')}`);
      return;
    }

    try {
      const profile = await exchangeOAuthCode(provider, code, req);
      const user = db.upsertOAuthUser(profile);
      await db.flushCloud();
      const token = signToken(user);
      // Pass token in URL fragment (#) so browsers never send it in server HTTP logs / Referer
      res.redirect(`/#oauth_token=${encodeURIComponent(token)}`);
    } catch (err) {
      const message = (err as Error).message || 'Social login failed.';
      res.redirect(`/#auth_error=${encodeURIComponent(message)}`);
    }
  });

  // ---- Matches & Balls (M2) ----
  router.get('/matches', (_req, res) => {
    const rows = db.listMatches();
    const matches = rows.map((m) => {
      const cycleBalls = db.getBallsForCycle(m.id, m.cycle);
      const scorecard = computeScorecard(
        m.id,
        m.cycle,
        cycleBalls,
        m.meta,
        m.last_seq,
        m.status === 'upcoming' ? 'upcoming' : undefined
      );
      return {
        id: m.id,
        title: m.title,
        series: m.meta.series,
        teamA: { name: m.team_a, shortName: m.team_a_short, color: m.meta.teamA.color, accent: m.meta.teamA.accent },
        teamB: { name: m.team_b, shortName: m.team_b_short, color: m.meta.teamB.color, accent: m.meta.teamB.accent },
        format: m.format,
        maxOvers: m.max_overs,
        venue: m.venue,
        toss: m.meta.toss,
        pitchReport: m.meta.pitchReport,
        status: scorecard.status,
        cycle: m.cycle,
        lastSeq: m.last_seq,
        viewerCount: wsHub.getClientCount(m.id),
        scorecard,
      };
    });
    res.json({ matches });
  });

  router.get('/matches/:id', (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const cycleBalls = db.getBallsForCycle(match.id, match.cycle);
    const scorecard = computeScorecard(
      match.id,
      match.cycle,
      cycleBalls,
      match.meta,
      match.last_seq,
      match.status === 'upcoming' ? 'upcoming' : undefined
    );
    res.json({
      match: {
        id: match.id,
        title: match.title,
        series: match.meta.series,
        teamA: { name: match.team_a, shortName: match.team_a_short, color: match.meta.teamA.color, accent: match.meta.teamA.accent },
        teamB: { name: match.team_b, shortName: match.team_b_short, color: match.meta.teamB.color, accent: match.meta.teamB.accent },
        format: match.format,
        maxOvers: match.max_overs,
        venue: match.venue,
        toss: match.meta.toss,
        pitchReport: match.meta.pitchReport,
        status: scorecard.status,
        cycle: match.cycle,
        lastSeq: match.last_seq,
        viewerCount: wsHub.getClientCount(match.id),
      },
      scorecard,
      summaries: db.getInningsSummaries(match.id, match.cycle),
    });
  });

  // Required contract: GET /api/matches/:id/balls?since=<seq> -> { "balls": [...] }
  router.get('/matches/:id/balls', (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const sinceRaw = req.query.since;
    const since = sinceRaw !== undefined ? Number(sinceRaw) : 0;
    if (!Number.isFinite(since) || since < 0) {
      res.status(400).json({ error: 'Query param "since" must be a non-negative integer.' });
      return;
    }
    const defaultLimit = getMaxReplayBalls(match.max_overs);
    const limitRaw = req.query.limit !== undefined ? Number(req.query.limit) : defaultLimit;
    const limit = Number.isFinite(limitRaw)
      ? Math.min(2000, Math.max(1, Math.floor(limitRaw)))
      : defaultLimit;

    const balls = db.getBallsSince(match.id, Math.floor(since), limit);
    res.json({ balls, lastSeq: match.last_seq, cycle: match.cycle });
  });

  // ---- Predictions & Leaderboard (M4) ----
  router.post('/matches/:id/predictions', requireAuth, (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = req.body?.bucket;

    if (innings !== 1 && innings !== 2) {
      res.status(400).json({ error: 'innings must be 1 or 2.' });
      return;
    }
    if (!Number.isInteger(over) || over < 1 || over > match.max_overs) {
      res.status(400).json({ error: `over must be an integer between 1 and ${match.max_overs}.` });
      return;
    }
    if (!isValidBucket(bucket)) {
      res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", or "11+".' });
      return;
    }

    // Lock check: reject if over has already started or innings already finished
    const cycleBalls = db.getBallsForCycle(match.id, match.cycle);
    const scorecard = computeScorecard(match.id, match.cycle, cycleBalls, match.meta, match.last_seq);
    if (scorecard.status === 'completed') {
      res.status(409).json({ error: 'Match is already completed. Wait for the next match cycle.' });
      return;
    }
    if (innings === 1 && scorecard.innings1.completed) {
      res.status(409).json({ error: 'Innings 1 has already ended. Predictions are locked.' });
      return;
    }
    if (innings === 2 && scorecard.innings2?.completed) {
      res.status(409).json({ error: 'Innings 2 has already ended. Predictions are locked.' });
      return;
    }
    if (db.hasOverStarted(match.id, match.cycle, innings, over)) {
      res.status(409).json({
        error: `Predictions for innings ${innings}, over ${over} are locked because the over has already started.`,
      });
      return;
    }

    try {
      const prediction = db.createPrediction({
        matchId: match.id,
        cycle: match.cycle,
        userId: req.user!.id,
        innings,
        over,
        bucket,
      });
      res.status(201).json({ prediction });
    } catch (err) {
      const message = (err as Error).message || '';
      if (message.includes('UNIQUE constraint')) {
        res.status(409).json({
          error: `You already submitted a prediction for innings ${innings}, over ${over}.`,
        });
        return;
      }
      throw err;
    }
  });

  router.get('/matches/:id/predictions/me', requireAuth, (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const predictions = db.getUserPredictions(match.id, match.cycle, req.user!.id);
    res.json({ predictions, cycle: match.cycle });
  });

  router.get('/matches/:id/leaderboard', (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const leaderboard = db.getLeaderboard(match.id);
    res.json({ leaderboard });
  });

  // ---- Fan Chat (M5) ----
  router.get('/matches/:id/chat', (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
    const messages = db.getRecentChat(match.id, limit);
    res.json({ messages });
  });

  router.post('/matches/:id/chat', requireAuth, async (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }

    // Rate limit: 5 messages per 10 seconds per user per match (Redis-backed across replicas when REDIS_URL is set)
    const rateKey = `${match.id}:${req.user!.id}`;
    const limitCheck = await chatLimiter.check(rateKey);
    if (!limitCheck.allowed) {
      const retrySec = Math.ceil(limitCheck.retryAfterMs / 1000);
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${retrySec}s.`,
        retryAfterMs: limitCheck.retryAfterMs,
      });
      return;
    }

    // AI moderation (blocks abuse with HTTP 422)
    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      res.status(422).json({
        error: mod.reason || 'Message blocked by moderation.',
        category: mod.category || 'abuse',
        moderationProvider: mod.provider,
      });
      return;
    }

    const message = db.insertChatMessage({
      matchId: match.id,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
      text,
    });

    pubsub.publish(match.id, {
      type: 'chat',
      message,
    });

    res.status(201).json({
      message,
      rateLimitRemaining: limitCheck.remaining,
    });
  });

  // ---- Ask the Match AI (M6b) ----
  router.post('/matches/:id/ask', optionalAuth, async (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Please provide a question.' });
      return;
    }
    if (question.length > 400) {
      res.status(400).json({ error: 'Question must be under 400 characters.' });
      return;
    }

    // Lightweight per-user / IP limit to protect LLM quota under heavy fan spikes
    const askKey = `${match.id}:${req.user?.id || req.ip || 'anon'}`;
    const askLimit = await askLimiter.check(askKey);
    if (!askLimit.allowed) {
      res.status(429).json({ error: 'Too many questions right now. Please wait a few seconds.' });
      return;
    }

    // Cache identical normalized questions for the current ball (last_seq)
    const normalizedQ = question.toLowerCase().replace(/\s+/g, ' ').replace(/[?!.]+$/, '').trim();
    const cacheKey = `${match.id}:${match.last_seq}:${normalizedQ}`;
    const cached = askCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const cycleBalls = db.getBallsForCycle(match.id, match.cycle);
    const scorecard = computeScorecard(
      match.id,
      match.cycle,
      cycleBalls,
      match.meta,
      match.last_seq,
      match.status === 'upcoming' ? 'upcoming' : undefined
    );
    const factSheet = buildFactSheet(match.title, match.venue, scorecard, cycleBalls);
    const result = await askTheMatch(question, factSheet);

    if (askCache.size >= ASK_CACHE_MAX) {
      const oldestKey = askCache.keys().next().value;
      if (oldestKey) askCache.delete(oldestKey);
    }
    askCache.set(cacheKey, result);

    res.json(result);
  });

  // ---- Admin Simulation Controls (M1 + Contract) ----
  router.post('/matches/:id/simulate', requireAdmin, (req, res) => {
    const match = db.getMatch(paramId(req.params.id));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    const action = typeof req.body?.action === 'string' ? req.body.action : 'step';

    if (action === 'start') {
      simulator.start();
      res.json({ ok: true, running: true });
      return;
    }
    if (action === 'stop') {
      simulator.stop();
      res.json({ ok: true, running: false });
      return;
    }
    if (action === 'reset') {
      const scorecard = simulator.resetCycle(match.id);
      res.json({ ok: true, scorecard, running: simulator.isRunning() });
      return;
    }

    const validOutcomes = new Set(['0', '1', '2', '3', '4', '6', 'W', 'WD', 'NB']);
    const rawOutcome = typeof req.body?.outcome === 'string' ? req.body.outcome.toUpperCase() : undefined;
    const outcome = rawOutcome && validOutcomes.has(rawOutcome)
      ? (rawOutcome as SimulateOptions['outcome'])
      : undefined;

    const countRaw = req.body?.count !== undefined ? Number(req.body.count) : 1;
    const count = Number.isInteger(countRaw) ? Math.min(24, Math.max(1, countRaw)) : 1;

    const balls = [];
    let lastScorecard = null;
    for (let i = 0; i < count; i++) {
      const result = simulator.step({
        targetMatchId: match.id,
        outcome: i === 0 ? outcome : undefined,
      });
      if (result.ball) balls.push(result.ball);
      lastScorecard = result.scorecard;
    }

    res.json({
      ok: true,
      ball: balls[balls.length - 1] || null,
      balls,
      scorecard: lastScorecard,
      running: simulator.isRunning(),
    });
  });

  return router;
}
