import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  deleteCommand,
  getProtocolFilePath,
  loadProtocol,
  resetProtocol,
  saveProtocol,
  updateProfileMetadata,
  upsertCommand,
} from './server/protocolStore.ts';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

function hasForbiddenKeys(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasForbiddenKeys);
  }
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasForbiddenKeys((value as Record<string, unknown>)[key])) {
      return true;
    }
  }
  return false;
}

function rejectCrossOriginMutations(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const forwardedHost = req.headers['x-forwarded-host'];
  const hostHeader = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost || req.headers.host;

  if (!hostHeader) {
    res.status(403).json({ error: 'Missing Host header.' });
    return;
  }

  try {
    const parsedOrigin = new URL(origin);
    const allowedHosts = new Set([hostHeader.toLowerCase()]);
    if (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1') {
      allowedHosts.add(`localhost:${PORT}`);
      allowedHosts.add(`127.0.0.1:${PORT}`);
    }
    if (!allowedHosts.has(parsedOrigin.host.toLowerCase())) {
      res.status(403).json({ error: 'Cross-origin mutation blocked.' });
      return;
    }
    next();
  } catch {
    res.status(403).json({ error: 'Invalid Origin header.' });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', express.json({ limit: '256kb' }));
  app.use('/api', rejectCrossOriginMutations);
  app.use('/api', (req, res, next) => {
    if (hasForbiddenKeys(req.body)) {
      res.status(400).json({ error: 'Request contains disallowed property keys.' });
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      protocolFile: getProtocolFilePath(),
    });
  });

  app.get('/api/protocol', (_req, res) => {
    try {
      const profile = loadProtocol();
      res.json(profile);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load protocol file.',
      });
    }
  });

  app.put('/api/protocol/metadata', (req, res) => {
    try {
      const profile = updateProfileMetadata(req.body);
      res.json(profile);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid protocol metadata.',
      });
    }
  });

  app.post('/api/protocol/commands', (req, res) => {
    try {
      const result = upsertCommand(req.body);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid command definition.',
      });
    }
  });

  app.put('/api/protocol/commands/:id', (req, res) => {
    try {
      const result = upsertCommand(req.body, String(req.params.id));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid command update.',
      });
    }
  });

  app.delete('/api/protocol/commands/:id', (req, res) => {
    try {
      const profile = deleteCommand(String(req.params.id));
      res.json(profile);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete command.';
      const status = message.includes('not found') ? 404 : 400;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/protocol/import', (req, res) => {
    try {
      const profile = saveProtocol(req.body);
      res.json(profile);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid protocol JSON import.',
      });
    }
  });

  app.post('/api/protocol/reset', (_req, res) => {
    try {
      const profile = resetProtocol();
      res.json(profile);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reset protocol.',
      });
    }
  });

  app.get('/api/protocol/export', (_req, res) => {
    try {
      const profile = loadProtocol();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="hoco-protocol.json"');
      res.send(JSON.stringify(profile, null, 2) + '\n');
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to export protocol.',
      });
    }
  });

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`HocoLink server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
