import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { hashPassword } from './auth.js';
import {
  DEMO_TEAM_AUS,
  DEMO_TEAM_IND,
  SHOWCASE_TEAM_ENG,
  SHOWCASE_TEAM_SA,
  getKeepCycles,
  type BallEvent,
  type ExtraType,
  type MatchMeta,
  type PredictionBucket,
  type WicketType,
} from './cricket.js';

export const MAX_CHAT_MESSAGES_PER_MATCH = 2000;

export interface PruneResult {
  keepCycles: number;
  cutoffCycle: number;
  deletedBalls: number;
  deletedSummaries: number;
  deletedChat: number;
}

export type AuthProvider = 'local' | 'google' | 'facebook' | 'github';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: 'fan' | 'admin';
  auth_provider?: AuthProvider;
  avatar_url?: string | null;
  created_at: number;
}

export interface MatchRecord {
  id: string;
  title: string;
  team_a: string;
  team_a_short: string;
  team_b: string;
  team_b_short: string;
  format: string;
  max_overs: number;
  venue: string;
  status: 'live' | 'innings_break' | 'completed' | 'upcoming';
  cycle: number;
  last_seq: number;
  meta: MatchMeta;
  updated_at: number;
}

export interface PredictionRecord {
  id: number;
  matchId: string;
  cycle: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: 'pending' | 'scored';
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  createdAt: number;
  scoredAt: number | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
}

export interface ChatMessageRecord {
  id: number;
  matchId: string;
  userId: string;
  userName: string;
  userRole: 'fan' | 'admin';
  text: string;
  ts: number;
}

export interface InningsSummaryRecord {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  summaryText: string;
  highlights: string[];
  source: string;
  ts: number;
}

export class KrikbuzzDB {
  private readonly db: DatabaseSync;

  constructor(dbPath: string = config.dbPath) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.initSchema();
    this.migrateUsersTable();
    this.seed();
  }

  private migrateUsersTable(): void {
    const cols = this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('auth_provider')) {
      this.db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local';");
    }
    if (!names.has('avatar_url')) {
      this.db.exec('ALTER TABLE users ADD COLUMN avatar_url TEXT;');
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
        auth_provider TEXT NOT NULL DEFAULT 'local',
        avatar_url TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        team_a TEXT NOT NULL,
        team_a_short TEXT NOT NULL,
        team_b TEXT NOT NULL,
        team_b_short TEXT NOT NULL,
        format TEXT NOT NULL,
        max_overs INTEGER NOT NULL,
        venue TEXT NOT NULL,
        status TEXT NOT NULL,
        cycle INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        meta_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        legal_ball INTEGER NOT NULL,
        striker TEXT NOT NULL,
        non_striker TEXT NOT NULL,
        bowler TEXT NOT NULL,
        runs_bat INTEGER NOT NULL,
        runs_extras INTEGER NOT NULL,
        extra_type TEXT,
        runs_total INTEGER NOT NULL,
        wicket INTEGER NOT NULL,
        wicket_type TEXT,
        dismissed_batter TEXT,
        commentary TEXT NOT NULL DEFAULT '',
        commentary_source TEXT NOT NULL DEFAULT 'pending',
        ts INTEGER NOT NULL,
        UNIQUE(match_id, seq),
        FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, innings, over_num);

      CREATE TABLE IF NOT EXISTS predictions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        innings INTEGER NOT NULL,
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scored')),
        actual_runs INTEGER,
        actual_bucket TEXT,
        points INTEGER,
        created_at INTEGER NOT NULL,
        scored_at INTEGER,
        UNIQUE(match_id, cycle, user_id, innings, over_num),
        FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(match_id, cycle, innings, over_num);
      CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions(match_id, user_id);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        ts INTEGER NOT NULL,
        FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chat_match_ts ON chat_messages(match_id, ts);

      CREATE TABLE IF NOT EXISTS innings_summaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL,
        summary_text TEXT NOT NULL,
        highlights_json TEXT NOT NULL,
        source TEXT NOT NULL,
        ts INTEGER NOT NULL,
        UNIQUE(match_id, cycle, innings),
        FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE
      );
    `);
  }

  private seed(): void {
    // Seed admin user idempotently
    const existingAdmin = this.getUserByEmail(config.adminEmail);
    if (!existingAdmin) {
      this.createUser({
        id: 'user-admin',
        email: config.adminEmail,
        name: config.adminName,
        passwordHash: hashPassword(config.adminPassword),
        role: 'admin',
      });
    }

    // Seed primary always-live demo match
    if (!this.getMatch('demo')) {
      const demoMeta: MatchMeta = {
        teamA: DEMO_TEAM_IND,
        teamB: DEMO_TEAM_AUS,
        toss: 'India won the toss and elected to bat first',
        series: 'Krikbuzz Champions T20 Series · Match 1',
        pitchReport: 'True bounce under floodlights, average 1st innings score 178',
        maxOvers: 20,
        inningsOrder: ['IND', 'AUS'],
      };
      this.db
        .prepare(
          `INSERT INTO matches (id, title, team_a, team_a_short, team_b, team_b_short, format, max_overs, venue, status, cycle, last_seq, meta_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'demo',
          'IND vs AUS · 1st T20I',
          DEMO_TEAM_IND.name,
          DEMO_TEAM_IND.shortName,
          DEMO_TEAM_AUS.name,
          DEMO_TEAM_AUS.shortName,
          'T20',
          20,
          'Wankhede Stadium, Mumbai',
          'live',
          1,
          0,
          JSON.stringify(demoMeta),
          Date.now()
        );
    }

    // Seed secondary showcase match (upcoming)
    if (!this.getMatch('eng-sa')) {
      const engMeta: MatchMeta = {
        teamA: SHOWCASE_TEAM_ENG,
        teamB: SHOWCASE_TEAM_SA,
        toss: 'Toss at 19:00 IST',
        series: 'Krikbuzz Champions T20 Series · Match 2',
        pitchReport: 'Black soil surface offering grip for spinners in the middle overs',
        maxOvers: 20,
        inningsOrder: ['ENG', 'SA'],
      };
      this.db
        .prepare(
          `INSERT INTO matches (id, title, team_a, team_a_short, team_b, team_b_short, format, max_overs, venue, status, cycle, last_seq, meta_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'eng-sa',
          'ENG vs SA · 2nd T20I',
          SHOWCASE_TEAM_ENG.name,
          SHOWCASE_TEAM_ENG.shortName,
          SHOWCASE_TEAM_SA.name,
          SHOWCASE_TEAM_SA.shortName,
          'T20',
          20,
          'M. Chinnaswamy Stadium, Bengaluru',
          'upcoming',
          1,
          0,
          JSON.stringify(engMeta),
          Date.now()
        );
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- Users ----
  createUser(input: {
    id?: string;
    email: string;
    name: string;
    passwordHash: string;
    role: 'fan' | 'admin';
    authProvider?: AuthProvider;
    avatarUrl?: string | null;
  }): UserRecord {
    const id = input.id || `user-${crypto.randomUUID()}`;
    const email = input.email.toLowerCase().trim();
    const authProvider = input.authProvider || 'local';
    const avatarUrl = input.avatarUrl ?? null;
    const createdAt = Date.now();
    this.db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, auth_provider, avatar_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, email, input.name.trim(), input.passwordHash, input.role, authProvider, avatarUrl, createdAt);
    return {
      id,
      email,
      name: input.name.trim(),
      password_hash: input.passwordHash,
      role: input.role,
      auth_provider: authProvider,
      avatar_url: avatarUrl,
      created_at: createdAt,
    };
  }

  upsertOAuthUser(input: {
    provider: Exclude<AuthProvider, 'local'>;
    email: string;
    name: string;
    avatarUrl?: string | null;
  }): UserRecord {
    const email = input.email.toLowerCase().trim();
    const existing = this.getUserByEmail(email);
    if (existing) {
      // Never allow social OAuth login to silently take over a seeded admin account
      if (existing.role === 'admin') {
        throw new Error('Admin accounts must sign in with email and password.');
      }
      if (input.avatarUrl && input.avatarUrl !== existing.avatar_url) {
        this.db
          .prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
          .run(input.avatarUrl, existing.id);
      }
      return this.getUserById(existing.id)!;
    }

    // Unguessable placeholder prevents password-based login on OAuth-only accounts
    const placeholderHash = `oauth:${crypto.randomBytes(32).toString('hex')}`;
    return this.createUser({
      email,
      name: input.name.trim().slice(0, 60) || email.split('@')[0],
      passwordHash: placeholderHash,
      role: 'fan',
      authProvider: input.provider,
      avatarUrl: input.avatarUrl ?? null,
    });
  }

  getUserByEmail(email: string): UserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.toLowerCase().trim()) as unknown as UserRecord | undefined;
    return row ?? null;
  }

  getUserById(id: string): UserRecord | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRecord | undefined;
    return row ?? null;
  }

  // ---- Matches ----
  private mapMatch(row: Record<string, unknown>): MatchRecord {
    return {
      id: String(row.id),
      title: String(row.title),
      team_a: String(row.team_a),
      team_a_short: String(row.team_a_short),
      team_b: String(row.team_b),
      team_b_short: String(row.team_b_short),
      format: String(row.format),
      max_overs: Number(row.max_overs),
      venue: String(row.venue),
      status: row.status as MatchRecord['status'],
      cycle: Number(row.cycle),
      last_seq: Number(row.last_seq),
      meta: JSON.parse(String(row.meta_json)) as MatchMeta,
      updated_at: Number(row.updated_at),
    };
  }

  listMatches(): MatchRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM matches ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, id ASC')
      .all('demo') as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapMatch(r));
  }

  getMatch(id: string): MatchRecord | null {
    const row = this.db
      .prepare('SELECT * FROM matches WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapMatch(row) : null;
  }

  updateMatchStatus(id: string, status: MatchRecord['status']): void {
    this.db
      .prepare('UPDATE matches SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, Date.now(), id);
  }

  startNewCycle(id: string): MatchRecord {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const match = this.getMatch(id);
      if (!match) throw new Error(`Match ${id} not found`);
      const nextCycle = match.cycle + 1;
      const flippedOrder: [string, string] = [match.meta.inningsOrder[1], match.meta.inningsOrder[0]];
      const battingFirstTeam =
        flippedOrder[0] === match.meta.teamA.shortName ? match.meta.teamA.name : match.meta.teamB.name;
      const nextMeta: MatchMeta = {
        ...match.meta,
        inningsOrder: flippedOrder,
        toss: `${battingFirstTeam} won the toss and elected to bat first`,
      };
      this.db
        .prepare('UPDATE matches SET cycle = ?, status = ?, meta_json = ?, updated_at = ? WHERE id = ?')
        .run(nextCycle, 'live', JSON.stringify(nextMeta), Date.now(), id);
      this.pruneOldDataInTx(id, nextCycle, match.max_overs);
      this.db.exec('COMMIT');
      this.checkpointWal();
      return this.getMatch(id)!;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private pruneOldDataInTx(
    matchId: string,
    currentCycle: number,
    maxOvers: number
  ): PruneResult {
    const keepCycles = getKeepCycles(maxOvers);
    const cutoffCycle = currentCycle - keepCycles;

    let deletedBalls = 0;
    let deletedSummaries = 0;
    if (cutoffCycle >= 1) {
      const bRes = this.db
        .prepare('DELETE FROM balls WHERE match_id = ? AND cycle <= ?')
        .run(matchId, cutoffCycle);
      deletedBalls = Number(bRes.changes);

      const sRes = this.db
        .prepare('DELETE FROM innings_summaries WHERE match_id = ? AND cycle <= ?')
        .run(matchId, cutoffCycle);
      deletedSummaries = Number(sRes.changes);
    }

    const cRes = this.db
      .prepare(
        `DELETE FROM chat_messages
         WHERE match_id = ? AND id NOT IN (
           SELECT id FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?
         )`
      )
      .run(matchId, matchId, MAX_CHAT_MESSAGES_PER_MATCH);
    const deletedChat = Number(cRes.changes);

    return { keepCycles, cutoffCycle, deletedBalls, deletedSummaries, deletedChat };
  }

  /**
   * Prunes old match cycles of balls/summaries and caps chat history.
   * Never deletes users or predictions, and never resets matches.last_seq.
   */
  pruneOldData(matchId: string): PruneResult {
    const match = this.getMatch(matchId);
    if (!match) throw new Error(`Match ${matchId} not found`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = this.pruneOldDataInTx(matchId, match.cycle, match.max_overs);
      this.db.exec('COMMIT');
      this.checkpointWal();
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  checkpointWal(): void {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Safe to skip when another reader momentarily holds a snapshot
    }
  }

  // ---- Balls ----
  private mapBall(row: Record<string, unknown>): BallEvent {
    return {
      id: Number(row.id),
      matchId: String(row.match_id),
      seq: Number(row.seq),
      cycle: Number(row.cycle),
      innings: Number(row.innings) as 1 | 2,
      over: Number(row.over_num),
      ballInOver: Number(row.ball_in_over),
      legalBall: Boolean(row.legal_ball),
      striker: String(row.striker),
      nonStriker: String(row.non_striker),
      bowler: String(row.bowler),
      runsBat: Number(row.runs_bat),
      runsExtras: Number(row.runs_extras),
      extraType: (row.extra_type as ExtraType) ?? null,
      runsTotal: Number(row.runs_total),
      wicket: Boolean(row.wicket),
      wicketType: (row.wicket_type as WicketType) ?? null,
      dismissedBatter: row.dismissed_batter ? String(row.dismissed_batter) : null,
      commentary: String(row.commentary ?? ''),
      commentarySource: (row.commentary_source as BallEvent['commentarySource']) || 'pending',
      ts: Number(row.ts),
    };
  }

  insertBall(ball: Omit<BallEvent, 'id' | 'seq'>): BallEvent {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const matchRow = this.db
        .prepare('SELECT last_seq FROM matches WHERE id = ?')
        .get(ball.matchId) as { last_seq: number } | undefined;
      if (!matchRow) throw new Error(`Match ${ball.matchId} not found`);

      const nextSeq = Number(matchRow.last_seq) + 1;
      const result = this.db
        .prepare(
          `INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over, legal_ball,
            striker, non_striker, bowler, runs_bat, runs_extras, extra_type,
            runs_total, wicket, wicket_type, dismissed_batter, commentary, commentary_source, ts
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          ball.matchId,
          nextSeq,
          ball.cycle,
          ball.innings,
          ball.over,
          ball.ballInOver,
          ball.legalBall ? 1 : 0,
          ball.striker,
          ball.nonStriker,
          ball.bowler,
          ball.runsBat,
          ball.runsExtras,
          ball.extraType,
          ball.runsTotal,
          ball.wicket ? 1 : 0,
          ball.wicketType,
          ball.dismissedBatter,
          ball.commentary || '',
          ball.commentarySource || 'pending',
          ball.ts
        );

      this.db
        .prepare('UPDATE matches SET last_seq = ?, updated_at = ? WHERE id = ?')
        .run(nextSeq, ball.ts, ball.matchId);

      this.db.exec('COMMIT');

      return {
        ...ball,
        id: Number(result.lastInsertRowid),
        seq: nextSeq,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  updateBallCommentary(matchId: string, seq: number, commentary: string, source: 'llm' | 'grounded-fallback'): void {
    this.db
      .prepare('UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?')
      .run(commentary, source, matchId, seq);
  }

  getBallsSince(matchId: string, sinceSeq: number, limit = 500): BallEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM balls
         WHERE match_id = ? AND seq > ?
         ORDER BY seq ASC
         LIMIT ?`
      )
      .all(matchId, sinceSeq, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapBall(r));
  }

  getBallsForCycle(matchId: string, cycle: number): BallEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM balls
         WHERE match_id = ? AND cycle = ?
         ORDER BY seq ASC`
      )
      .all(matchId, cycle) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapBall(r));
  }

  hasOverStarted(matchId: string, cycle: number, innings: number, overNum: number): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 AS found FROM balls
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?
         LIMIT 1`
      )
      .get(matchId, cycle, innings, overNum);
    return Boolean(row);
  }

  getOverTotalRuns(matchId: string, cycle: number, innings: number, overNum: number): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(runs_total), 0) AS total FROM balls
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?`
      )
      .get(matchId, cycle, innings, overNum) as { total: number };
    return Number(row.total);
  }

  // ---- Predictions ----
  private mapPrediction(row: Record<string, unknown>): PredictionRecord {
    return {
      id: Number(row.id),
      matchId: String(row.match_id),
      cycle: Number(row.cycle),
      userId: String(row.user_id),
      innings: Number(row.innings) as 1 | 2,
      over: Number(row.over_num),
      bucket: row.bucket as PredictionBucket,
      status: row.status as 'pending' | 'scored',
      actualRuns: row.actual_runs === null ? null : Number(row.actual_runs),
      actualBucket: (row.actual_bucket as PredictionBucket | null) ?? null,
      points: row.points === null ? null : Number(row.points),
      createdAt: Number(row.created_at),
      scoredAt: row.scored_at === null ? null : Number(row.scored_at),
    };
  }

  createPrediction(input: {
    matchId: string;
    cycle: number;
    userId: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): PredictionRecord {
    const now = Date.now();
    const res = this.db
      .prepare(
        `INSERT INTO predictions (match_id, cycle, user_id, innings, over_num, bucket, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(input.matchId, input.cycle, input.userId, input.innings, input.over, input.bucket, now);

    return {
      id: Number(res.lastInsertRowid),
      matchId: input.matchId,
      cycle: input.cycle,
      userId: input.userId,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
      status: 'pending',
      actualRuns: null,
      actualBucket: null,
      points: null,
      createdAt: now,
      scoredAt: null,
    };
  }

  getPendingPredictionsForOver(
    matchId: string,
    cycle: number,
    innings: number,
    overNum: number
  ): PredictionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM predictions
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`
      )
      .all(matchId, cycle, innings, overNum) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapPrediction(r));
  }

  markPredictionScored(id: number, actualRuns: number, actualBucket: PredictionBucket, points: number): void {
    this.db
      .prepare(
        `UPDATE predictions
         SET status = 'scored', actual_runs = ?, actual_bucket = ?, points = ?, scored_at = ?
         WHERE id = ?`
      )
      .run(actualRuns, actualBucket, points, Date.now(), id);
  }

  getUserPredictions(matchId: string, cycle: number, userId: string): PredictionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM predictions
         WHERE match_id = ? AND cycle = ? AND user_id = ?
         ORDER BY innings DESC, over_num DESC`
      )
      .all(matchId, cycle, userId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapPrediction(r));
  }

  getLeaderboard(matchId: string): LeaderboardEntry[] {
    const rows = this.db
      .prepare(
        `SELECT
           p.user_id AS user_id,
           u.name AS name,
           COALESCE(SUM(CASE WHEN p.status = 'scored' THEN p.points ELSE 0 END), 0) AS points,
           COALESCE(SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
           COALESCE(SUM(CASE WHEN p.points = 3 THEN 1 ELSE 0 END), 0) AS close_hits,
           COUNT(p.id) AS total_predictions
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = ?
         GROUP BY p.user_id, u.name
         ORDER BY points DESC, exact_hits DESC, close_hits DESC, u.name ASC
         LIMIT 50`
      )
      .all(matchId) as Array<Record<string, unknown>>;

    return rows.map((r, idx) => ({
      rank: idx + 1,
      userId: String(r.user_id),
      name: String(r.name),
      points: Number(r.points),
      exactHits: Number(r.exact_hits),
      closeHits: Number(r.close_hits),
      totalPredictions: Number(r.total_predictions),
    }));
  }

  // ---- Chat ----
  insertChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: 'fan' | 'admin';
    text: string;
  }): ChatMessageRecord {
    const ts = Date.now();
    const res = this.db
      .prepare(
        `INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, ts)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(input.matchId, input.userId, input.userName, input.userRole, input.text, ts);
    return {
      id: Number(res.lastInsertRowid),
      matchId: input.matchId,
      userId: input.userId,
      userName: input.userName,
      userRole: input.userRole,
      text: input.text,
      ts,
    };
  }

  getRecentChat(matchId: string, limit = 50): ChatMessageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM chat_messages WHERE match_id = ? ORDER BY ts DESC, id DESC LIMIT ?
         ) ORDER BY ts ASC, id ASC`
      )
      .all(matchId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: Number(r.id),
      matchId: String(r.match_id),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userRole: r.user_role as 'fan' | 'admin',
      text: String(r.text),
      ts: Number(r.ts),
    }));
  }

  // ---- Innings Summaries (G2) ----
  saveInningsSummary(input: InningsSummaryRecord): void {
    this.db
      .prepare(
        `INSERT INTO innings_summaries (match_id, cycle, innings, summary_text, highlights_json, source, ts)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(match_id, cycle, innings) DO UPDATE SET
           summary_text = excluded.summary_text,
           highlights_json = excluded.highlights_json,
           source = excluded.source,
           ts = excluded.ts`
      )
      .run(
        input.matchId,
        input.cycle,
        input.innings,
        input.summaryText,
        JSON.stringify(input.highlights),
        input.source,
        input.ts
      );
  }

  getInningsSummaries(matchId: string, cycle: number): InningsSummaryRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM innings_summaries
         WHERE match_id = ? AND cycle = ?
         ORDER BY innings ASC`
      )
      .all(matchId, cycle) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      matchId: String(r.match_id),
      cycle: Number(r.cycle),
      innings: Number(r.innings) as 1 | 2,
      summaryText: String(r.summary_text),
      highlights: JSON.parse(String(r.highlights_json)) as string[],
      source: String(r.source),
      ts: Number(r.ts),
    }));
  }
}
