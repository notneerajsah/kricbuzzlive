import WebSocket from 'ws';
import { createServer } from '../server/src/index.js';
import { config } from '../server/src/config.js';

const CLIENT_COUNT = 50;
const BALLS_TO_BROADCAST = 5;

async function main() {
  const bundle = await createServer({
    dbPath: ':memory:',
    autoStartSimulator: false,
  });

  await new Promise<void>((resolve) => bundle.server.listen(0, '127.0.0.1', resolve));
  const addr = bundle.server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws?matchId=demo`;

  // Login as admin
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
  });
  const { token: adminToken } = (await loginRes.json()) as { token: string };

  // Seed 3 initial balls
  for (let i = 0; i < 3; i++) {
    await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ outcome: '1' }),
    });
  }

  // Connect 50 concurrent WebSocket clients
  const latenciesMs: number[] = [];
  const receivedPerClient = new Map<number, number[]>();
  const sockets: WebSocket[] = [];

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      receivedPerClient.set(idx, []);
      return new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        sockets.push(ws);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as { type: string; seq?: number; ts?: number };
          if (msg.type === 'hello') resolve();
          if (msg.type === 'ball' && typeof msg.seq === 'number' && typeof msg.ts === 'number') {
            latenciesMs.push(Date.now() - msg.ts);
            receivedPerClient.get(idx)!.push(msg.seq);
          }
        });
        ws.on('error', reject);
      });
    })
  );

  // Wait for all 50 clients to receive all 5 live balls
  const allReceived = new Promise<void>((resolve, reject) => {
    const check = setInterval(() => {
      let done = 0;
      for (const seqs of receivedPerClient.values()) {
        if (seqs.length >= BALLS_TO_BROADCAST) done += 1;
      }
      if (done === CLIENT_COUNT) {
        clearInterval(check);
        resolve();
      }
    }, 10);
    setTimeout(() => {
      clearInterval(check);
      reject(new Error('Timed out waiting for all 50 clients to receive all live balls'));
    }, 5000);
  });

  // Trigger 5 live deliveries
  for (let b = 0; b < BALLS_TO_BROADCAST; b++) {
    await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ outcome: b === 2 ? '6' : '4' }),
    });
    await new Promise((r) => setTimeout(r, 80));
  }

  await allReceived;

  // Verify every client received strictly increasing [4,5,6,7,8]
  for (const [idx, seqs] of receivedPerClient.entries()) {
    const expected = [4, 5, 6, 7, 8];
    if (JSON.stringify(seqs) !== JSON.stringify(expected)) {
      throw new Error(`Client ${idx} received unexpected seqs: ${seqs.join(',')}`);
    }
  }

  // Test reconnect replay from seq=3
  const replaySeqs: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const rws = new WebSocket(`${wsUrl}&since=3`);
    rws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        replaySeqs.push(msg.seq);
        if (replaySeqs.length === 5) {
          rws.close();
          resolve();
        }
      }
    });
    rws.on('error', reject);
    setTimeout(() => reject(new Error('Reconnect replay timeout')), 3000);
  });
  if (JSON.stringify(replaySeqs) !== JSON.stringify([4, 5, 6, 7, 8])) {
    throw new Error(`Reconnect replay mismatch: ${replaySeqs.join(',')}`);
  }

  latenciesMs.sort((a, b) => a - b);
  const p50 = latenciesMs[Math.floor(latenciesMs.length * 0.5)];
  const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)];
  const max = latenciesMs[latenciesMs.length - 1];
  const avg = (latenciesMs.reduce((s, v) => s + v, 0) / latenciesMs.length).toFixed(1);

  console.log(`\n✅ 50-client WebSocket fan-out PASSED`);
  console.log(`   Clients:    ${CLIENT_COUNT}/50 received all ${BALLS_TO_BROADCAST} balls (${CLIENT_COUNT * BALLS_TO_BROADCAST} total deliveries)`);
  console.log(`   Latency:    avg ${avg}ms | p50 ${p50}ms | p95 ${p95}ms | max ${max}ms (SLA: < 1000ms)`);
  console.log(`   Replay:     since=3 replayed [${replaySeqs.join(', ')}] in order with 0 gaps/dupes\n`);

  if (max >= 1000) {
    throw new Error(`Fan-out SLA violated: max latency ${max}ms >= 1000ms`);
  }

  for (const s of sockets) s.close();
  await bundle.shutdown();
}

main().catch((err) => {
  console.error('❌ Load test FAILED:', err);
  process.exit(1);
});
