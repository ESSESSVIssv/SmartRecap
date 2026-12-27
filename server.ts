import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  getHealthPayload,
  runMemorySearch,
  runSummarize,
  runTranscribe,
  verifyAuthHeader,
} from './api/_shared.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  try {
    await verifyAuthHeader(req.headers.authorization);
    next();
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    const result = getHealthPayload();
    res.status(result.status).json(result.body);
  });

  app.post('/api/ai/summarize', requireAuth, async (req, res) => {
    const result = await runSummarize(req.body);
    res.status(result.status).json(result.body);
  });

  app.post('/api/ai/transcribe', requireAuth, async (req, res) => {
    const result = await runTranscribe(req.body);
    res.status(result.status).json(result.body);
  });

  app.post('/api/ai/memory-search', requireAuth, async (req, res) => {
    const result = await runMemorySearch(req.body);
    res.status(result.status).json(result.body);
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SmartRecap server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartRecap server:', err);
  process.exit(1);
});
