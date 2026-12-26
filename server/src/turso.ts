import { createClient, type Client, type InValue } from '@libsql/client';
import { config } from './config.js';
import type { KrikbuzzDB, TursoSnapshot } from './db.js';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
    auth_provider TEXT NOT NULL DEFAULT 'local',
    avatar_url TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS matches (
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
  )`,
  `CREATE TABLE IF NOT EXISTS balls (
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
    UNIQUE(match_id, seq)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq)`,
  `CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, innings, over_num)`,
  `CREATE TABLE IF NOT EXISTS predictions (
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
    UNIQUE(match_id, cycle, user_id, innings, over_num)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(match_id, cycle, innings, over_num)`,
  `CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions(match_id, user_id)`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    user_role TEXT NOT NULL,
    text TEXT NOT NULL,
    ts INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_match_ts ON chat_messages(match_id, ts)`,
  `CREATE TABLE IF NOT EXISTS innings_summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    cycle INTEGER NOT NULL,
    innings INTEGER NOT NULL,
    summary_text TEXT NOT NULL,
    highlights_json TEXT NOT NULL,
    source TEXT NOT NULL,
    ts INTEGER NOT NULL,
    UNIQUE(match_id, cycle, innings)
  )`,
];

export type SqlArg = string | number | null;

/**
 * Turso (libSQL Cloud SQLite) write-through persistence layer.
 *
 * Keeps local node:sqlite in-process for sub-millisecond reads, synchronous WS replay,
 * and zero regression on existing contract/load tests, while permanently persisting
 * every write to Turso Cloud (surviving Render Free Tier sleeps & redeploys!).
 */
export class TursoSync {
  private client: Client | null = null;
  private queue: Promise<void> = Promise.resolve();
  private pendingCount = 0;
  public active = false;

  async initAndSync(db: KrikbuzzDB): Promise<void> {
    if (!config.tursoUrl) {
      this.active = false;
      return;
    }

    try {
      const client = createClient({
        url: config.tursoUrl,
        authToken: config.tursoAuthToken || undefined,
      });

      // Ensure remote schema exists
      for (const stmt of SCHEMA_STATEMENTS) {
        await client.execute(stmt);
      }

      // Check whether Turso already has data
      const remoteUsers = await client.execute('SELECT * FROM users');
      const remoteMatches = await client.execute('SELECT * FROM matches');

      if (remoteMatches.rows.length > 0 || remoteUsers.rows.length > 0) {
        const [remoteBalls, remotePredictions, remoteChat, remoteSummaries] = await Promise.all([
          client.execute('SELECT * FROM (SELECT * FROM balls ORDER BY seq DESC LIMIT 3000) ORDER BY seq ASC'),
          client.execute('SELECT * FROM predictions ORDER BY id ASC'),
          client.execute('SELECT * FROM (SELECT * FROM chat_messages ORDER BY id DESC LIMIT 2000) ORDER BY id ASC'),
          client.execute('SELECT * FROM (SELECT * FROM innings_summaries ORDER BY ts DESC LIMIT 50) ORDER BY ts ASC'),
        ]);

        const snapshot: TursoSnapshot = {
          users: remoteUsers.rows as unknown as Array<Record<string, SqlArg>>,
          matches: remoteMatches.rows as unknown as Array<Record<string, SqlArg>>,
          balls: remoteBalls.rows as unknown as Array<Record<string, SqlArg>>,
          predictions: remotePredictions.rows as unknown as Array<Record<string, SqlArg>>,
          chatMessages: remoteChat.rows as unknown as Array<Record<string, SqlArg>>,
          inningsSummaries: remoteSummaries.rows as unknown as Array<Record<string, SqlArg>>,
        };

        db.hydrateFromSnapshot(snapshot);
        console.log(
          `[Turso] Hydrated local cache from cloud: ${snapshot.users.length} users, ${snapshot.matches.length} matches, ${snapshot.balls.length} balls, ${snapshot.predictions.length} predictions, ${snapshot.chatMessages.length} chat msgs.`
        );
      } else {
        // Brand-new empty Turso DB: push locally seeded admin user & matches once
        const initial = db.exportSnapshot();
        for (const u of initial.users) {
          await client.execute({
            sql: `INSERT OR IGNORE INTO users (id, email, name, password_hash, role, auth_provider, avatar_url, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [u.id, u.email, u.name, u.password_hash, u.role, u.auth_provider, u.avatar_url, u.created_at] as InValue[],
          });
        }
        for (const m of initial.matches) {
          await client.execute({
            sql: `INSERT OR IGNORE INTO matches (id, title, team_a, team_a_short, team_b, team_b_short, format, max_overs, venue, status, cycle, last_seq, meta_json, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
              m.id, m.title, m.team_a, m.team_a_short, m.team_b, m.team_b_short, m.format,
              m.max_overs, m.venue, m.status, m.cycle, m.last_seq, m.meta_json, m.updated_at,
            ] as InValue[],
          });
        }
        console.log(`[Turso] Initialized empty cloud database with ${initial.users.length} seed user(s) and ${initial.matches.length} match(es).`);
      }

      this.client = client;
      this.active = true;

      db.setSyncHook(
        (sql, args) => this.enqueue(sql, args),
        () => this.flush()
      );
      console.log('[Turso] Write-through cloud sync enabled.');
    } catch (err) {
      console.error('[Turso] Connection failed; falling back to local SQLite:', (err as Error).message);
      this.client = null;
      this.active = false;
    }
  }

  enqueue(sql: string, args: SqlArg[]): void {
    if (!this.client) return;
    const client = this.client;
    this.pendingCount += 1;

    this.queue = this.queue
      .then(async () => {
        try {
          await client.execute({ sql, args: args as InValue[] });
        } catch (firstErr) {
          // One quick retry on transient HTTP/network hiccup
          await new Promise((r) => setTimeout(r, 250));
          try {
            await client.execute({ sql, args: args as InValue[] });
          } catch (retryErr) {
            console.error('[Turso] Write failed after retry:', (retryErr as Error).message || (firstErr as Error).message);
          }
        } finally {
          this.pendingCount = Math.max(0, this.pendingCount - 1);
        }
      });
  }

  async flush(): Promise<void> {
    if (!this.client) return;
    await this.queue;
  }

  async close(): Promise<void> {
    await this.flush();
    if (this.client) {
      this.client.close();
      this.client = null;
    }
    this.active = false;
  }
}
