import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { KrikbuzzDB } from './db.js';
import { TursoSync } from './turso.js';
import { MatchPubSub } from './pubsub.js';
import { MatchSimulator } from './simulator.js';
import { MatchWebSocketHub } from './ws.js';
import { createApiRouter } from './routes.js';

export interface ServerBundle {
  app: express.Express;
  server: http.Server;
  db: KrikbuzzDB;
  pubsub: MatchPubSub;
  simulator: MatchSimulator;
  wsHub: MatchWebSocketHub;
  shutdown: () => Promise<void>;
}

export async function createServer(options: {
  dbPath?: string;
  autoStartSimulator?: boolean;
  simulatorIntervalMs?: number;
} = {}): Promise<ServerBundle> {
  const db = new KrikbuzzDB(options.dbPath ?? config.dbPath);
  const turso = new TursoSync();
  // Only hydrate from Turso Cloud when using a persistent/default DB (never in isolated :memory: tests)
  if ((options.dbPath ?? config.dbPath) !== ':memory:') {
    await turso.initAndSync(db);
  }
  const pubsub = new MatchPubSub();
  await pubsub.init();

  const simulator = new MatchSimulator(
    db,
    pubsub,
    'demo',
    options.simulatorIntervalMs ?? config.simulatorIntervalMs
  );

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Lightweight gzip compression for hashed JS/CSS static assets (zero extra dependencies)
  const assetsRoot = path.resolve(process.cwd(), 'dist', 'client', 'assets');
  app.use((req, res, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (req.method === 'GET' && accept.includes('gzip') && req.path.startsWith('/assets/')) {
      const target = path.resolve(process.cwd(), 'dist', 'client', req.path.replace(/^\/+/, ''));
      if (
        target.startsWith(assetsRoot + path.sep) &&
        fs.existsSync(target) &&
        (target.endsWith('.js') || target.endsWith('.css'))
      ) {
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader(
          'Content-Type',
          target.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/css; charset=utf-8'
        );
        fs.createReadStream(target).pipe(zlib.createGzip()).pipe(res);
        return;
      }
    }
    next();
  });

  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub(server, db, pubsub);
  // Track cross-instance viewer presence via Redis so dedicated simulator pods know when fans are watching
  let remoteDemoViewers = false;
  const presencePoll = setInterval(() => {
    void pubsub.hasRemoteViewers('demo').then((ok) => {
      remoteDemoViewers = ok;
    });
  }, 10_000);
  presencePoll.unref();
  // Viewer-gate background LLM calls (commentary & innings summary spend 0 tokens when idle)
  simulator.setViewerCheck((matchId) => wsHub.getClientCount(matchId) > 0 || (matchId === 'demo' && remoteDemoViewers));

  app.use('/api', createApiRouter({ db, pubsub, simulator, wsHub }));

  // Serve built React SPA if present with optimal cache headers for Lighthouse/CWV
  const clientDist = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        etag: true,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );
    app.get(/^\/(?!api|ws|assets)(?!.*\.[a-zA-Z0-9]+$).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        health: '/api/health',
        ws: '/ws?matchId=demo&since=0',
      });
    });
  }

  // Error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Server] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  if (options.autoStartSimulator ?? config.simulatorAutoStart) {
    simulator.start();
  }

  const shutdown = async () => {
    clearInterval(presencePoll);
    simulator.stop();
    wsHub.close();
    await pubsub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await turso.close();
    db.close();
  };

  return { app, server, db, pubsub, simulator, wsHub, shutdown };
}

// Start directly when executed as main entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('server', 'src', 'index.js'));
if (isMain) {
  createServer()
    .then(({ server, shutdown }) => {
      server.listen(config.port, '0.0.0.0', () => {
        console.log(`\n🏏 Krikbuzz Live running on http://localhost:${config.port}`);
        console.log(`   WebSocket: ws://localhost:${config.port}/ws?matchId=demo&since=0`);
        console.log(`   LLM mode:  ${config.llm.provider} (${config.llm.model})`);
        console.log(`   Admin:     ${config.adminEmail} / ${config.adminPassword}\n`);
      });

      const handleSignal = () => {
        console.log('\nShutting down Krikbuzz Live...');
        void shutdown().then(() => process.exit(0));
      };
      process.on('SIGINT', handleSignal);
      process.on('SIGTERM', handleSignal);
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
