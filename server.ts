import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { getDb } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { seedIfEmpty } from './server/seed.ts';
import { setupWebSocket } from './server/ws.ts';

async function startServer() {
  // Initialize SQLite database & seed multi-tenant demo cafes if empty
  getDb();
  seedIfEmpty();

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Mount API routes
  app.use('/api', createApiRouter());

  const server = http.createServer(app);
  setupWebSocket(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`CafeOS server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
