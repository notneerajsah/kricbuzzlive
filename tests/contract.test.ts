import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer, type ServerBundle } from '../server/src/index.js';
import { config } from '../server/src/config.js';

let bundle: ServerBundle;
let baseUrl: string;
let wsUrl: string;

test.before(async () => {
  bundle = await createServer({
    dbPath: ':memory:',
    autoStartSimulator: false,
  });
  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  const addr = bundle.server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
});

test.after(async () => {
  await bundle.shutdown();
});

async function apiJson(path: string, init: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

test('full required contract: health, auth, roles, simulate, replay, predictions, chat, ask', async () => {
  // 1. GET /api/health
  const health = await apiJson('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  // 2. Auth signup (attempting role escalation to admin must be ignored server-side)
  const signup = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: 'fan1@test.com',
      password: 'Password123',
      name: 'Fan One',
      role: 'admin',
    }),
  });
  assert.equal(signup.status, 201);
  assert.ok(typeof signup.body.token === 'string');
  const fanUser = signup.body.user as { role: string; id: string };
  assert.equal(fanUser.role, 'fan');
  const fanToken = signup.body.token as string;

  // Duplicate signup rejected
  const dupSignup = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: 'fan1@test.com', password: 'Password123', name: 'Fan One' }),
  });
  assert.equal(dupSignup.status, 409);

  // Login works for fan and seeded admin
  const fanLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'fan1@test.com', password: 'Password123' }),
  });
  assert.equal(fanLogin.status, 200);

  const adminLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.token as string;
  assert.equal((adminLogin.body.user as { role: string }).role, 'admin');

  // 3. Admin-only simulate enforcement
  const unauthSim = await apiJson('/api/matches/demo/simulate', { method: 'POST', body: '{}' });
  assert.equal(unauthSim.status, 401);

  const fanSim = await apiJson('/api/matches/demo/simulate', { method: 'POST', body: '{}' }, fanToken);
  assert.equal(fanSim.status, 403);

  // 4. Simulate 3 balls in over 1 first
  for (let i = 0; i < 3; i++) {
    const step = await apiJson(
      '/api/matches/demo/simulate',
      { method: 'POST', body: JSON.stringify({ outcome: '4' }) },
      adminToken
    );
    assert.equal(step.status, 200);
  }

  // GET /api/matches and balls?since=1
  const matches = await apiJson('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok((matches.body.matches as Array<{ id: string }>).some((m) => m.id === 'demo'));

  const ballsSince1 = await apiJson('/api/matches/demo/balls?since=1');
  assert.equal(ballsSince1.status, 200);
  const list = ballsSince1.body.balls as Array<{ seq: number }>;
  assert.deepEqual(list.map((b) => b.seq), [2, 3]);

  // 5. Predictions: locked over 1 rejected, upcoming over 2 accepted, duplicate rejected
  const lockedPred = await apiJson(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }) },
    fanToken
  );
  assert.equal(lockedPred.status, 409);

  const validPred = await apiJson(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }) },
    fanToken
  );
  assert.equal(validPred.status, 201);

  const dupPred = await apiJson(
    '/api/matches/demo/predictions',
    { method: 'POST', body: JSON.stringify({ innings: 1, over: 2, bucket: '0-5' }) },
    fanToken
  );
  assert.equal(dupPred.status, 409);

  // Finish over 1 (3 more legal balls) + bowl entire over 2 with 6 fours (=24 runs -> bucket '11+' -> 10 pts!)
  for (let i = 0; i < 9; i++) {
    await apiJson(
      '/api/matches/demo/simulate',
      { method: 'POST', body: JSON.stringify({ outcome: '4' }) },
      adminToken
    );
  }

  const lb = await apiJson('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  const board = lb.body.leaderboard as Array<{ userId: string; points: number; exactHits: number }>;
  assert.equal(board.length, 1);
  assert.equal(board[0].userId, fanUser.id);
  assert.equal(board[0].points, 10);
  assert.equal(board[0].exactHits, 1);

  // 6. WebSocket replay before live (since=8 -> should receive 9,10,11,12 in order, then live 13!)
  const replayedSeqs: number[] = [];
  const ws = new WebSocket(`${wsUrl}?matchId=demo&since=8`);
  await new Promise<void>((resolve, reject) => {
    let triggeredLive = false;
    const timeout = setTimeout(() => reject(new Error(`WS replay timeout; got ${replayedSeqs.join(',')}`)), 5000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        replayedSeqs.push(msg.seq);
        if (replayedSeqs.length === 4 && !triggeredLive) {
          triggeredLive = true;
          void apiJson('/api/matches/demo/simulate', { method: 'POST', body: JSON.stringify({ outcome: '1' }) }, adminToken);
        }
        if (replayedSeqs.length === 5) {
          clearTimeout(timeout);
          resolve();
        }
      }
    });
    ws.on('error', reject);
  });
  ws.close();
  assert.deepEqual(replayedSeqs, [9, 10, 11, 12, 13]);

  // 7. Fan chat: clean allowed, abuse blocked (422), rate limit enforced (429 on 6th msg in 10s)
  const abuse = await apiJson(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'you are a fucking idiot' }) },
    fanToken
  );
  assert.equal(abuse.status, 422);

  // Use a fresh fan so the blocked abuse message doesn't consume quota in rate limit assertion
  const fan2 = await apiJson('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: 'fan2@test.com', password: 'Password123', name: 'Fan Two' }),
  });
  const fan2Token = fan2.body.token as string;
  for (let i = 1; i <= 5; i++) {
    const okMsg = await apiJson(
      '/api/matches/demo/chat',
      { method: 'POST', body: JSON.stringify({ text: `Go India! cheer ${i}` }) },
      fan2Token
    );
    assert.equal(okMsg.status, 201);
  }
  const rateLimited = await apiJson(
    '/api/matches/demo/chat',
    { method: 'POST', body: JSON.stringify({ text: 'sixth message too fast' }) },
    fan2Token
  );
  assert.equal(rateLimited.status, 429);

  // 8. Ask the match: grounded answer & refusal
  const askTop = await apiJson('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert.equal(askTop.status, 200);
  assert.equal(askTop.body.refused, false);
  assert.match(String(askTop.body.answer), /top scorer/i);

  const askRefuse = await apiJson('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What will the weather be tomorrow?' }),
  });
  assert.equal(askRefuse.status, 200);
  assert.equal(askRefuse.body.refused, true);
});

test('WebSocket ?since=0 replay is capped to 1 full T20 match (300 balls) with replayTruncated=true', async () => {
  // Seed enough balls directly so demo has > 300 balls
  const before = bundle.db.getMatch('demo')!.last_seq;
  const toInsert = Math.max(0, 315 - before);
  for (let i = 0; i < toInsert; i++) {
    bundle.db.insertBall({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      ballInOver: 1,
      legalBall: true,
      striker: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc',
      runsBat: 1,
      runsExtras: 0,
      extraType: null,
      runsTotal: 1,
      wicket: false,
      wicketType: null,
      dismissedBatter: null,
      commentary: 'Seeded ball',
      commentarySource: 'grounded-fallback',
      ts: Date.now(),
    });
  }
  const latestSeq = bundle.db.getMatch('demo')!.last_seq;
  assert.ok(latestSeq > 300);

  const replayedSeqs: number[] = [];
  let helloMsg: { replayTruncated?: boolean; maxReplayBalls?: number; replayingFrom?: number } = {};

  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=0`);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`Timed out; got ${replayedSeqs.length} balls`));
    }, 5000);

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        seq?: number;
        replayTruncated?: boolean;
        maxReplayBalls?: number;
        replayingFrom?: number;
      };
      if (msg.type === 'hello') {
        helloMsg = msg;
      }
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        replayedSeqs.push(msg.seq);
        if (replayedSeqs.length === 300) {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      }
    });
    ws.on('error', reject);
  });

  assert.equal(helloMsg.replayTruncated, true);
  assert.equal(helloMsg.maxReplayBalls, 300);
  assert.equal(helloMsg.replayingFrom, latestSeq - 300);
  assert.equal(replayedSeqs.length, 300);
  assert.equal(replayedSeqs[0], latestSeq - 300 + 1);
  assert.equal(replayedSeqs[replayedSeqs.length - 1], latestSeq);

  // REST default limit on T20 match should also match 300 balls
  const restBalls = await apiJson('/api/matches/demo/balls?since=0');
  assert.equal(restBalls.status, 200);
  assert.equal((restBalls.body.balls as unknown[]).length, 300);
});

test('social OAuth endpoints: providers list, unconfigured 501, unknown 404, CSRF state rejection', async () => {
  const providersRes = await apiJson('/api/auth/providers');
  assert.equal(providersRes.status, 200);
  const providers = providersRes.body.providers as Array<{ id: string; enabled: boolean }>;
  assert.deepEqual(providers.map((p) => p.id), ['google', 'facebook', 'github']);

  const unknownRes = await fetch(`${baseUrl}/api/auth/oauth/unknown`, {
    headers: { Accept: 'application/json' },
  });
  assert.equal(unknownRes.status, 404);

  const unconfiguredRes = await fetch(`${baseUrl}/api/auth/oauth/google`, {
    headers: { Accept: 'application/json' },
    redirect: 'manual',
  });
  assert.equal(unconfiguredRes.status, 501);

  const forgedCallback = await fetch(
    `${baseUrl}/api/auth/oauth/google/callback?code=fake&state=forged.sig`,
    { redirect: 'manual' }
  );
  assert.equal(forgedCallback.status, 302);
  assert.match(forgedCallback.headers.get('location') || '', /#auth_error=/);
});
