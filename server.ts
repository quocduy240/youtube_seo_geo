import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_ADMIN_EMAIL,
  DEFAULT_PUBLIC_SITE_URL,
} from './src/core/config';
import type { Env } from './src/core/types';
import { createWorkerApp } from './src/worker/app';
import { createLocalCloudflareBindings } from './src/worker/preview-store';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

let claimedTokenSalt: string | null = null;
let claimedTokenHash: Buffer | null = null;

function hashTokenScrypt(token: string, salt: string): Buffer {
  return crypto.scryptSync(token, salt, 32);
}

function isAuthInitialized(env: Env): boolean {
  return Boolean(
    env.ADMIN_TOKEN?.trim() ||
      env.CF_ACCESS_AUD?.trim() ||
      (claimedTokenSalt && claimedTokenHash),
  );
}

async function verifyClaimedToken(token: string): Promise<boolean> {
  if (!claimedTokenSalt || !claimedTokenHash) {
    return false;
  }
  const derived = hashTokenScrypt(token, claimedTokenSalt);
  if (derived.length !== claimedTokenHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, claimedTokenHash);
}

async function startServer() {
  const app = express();
  const canonicalSiteUrl =
    process.env.PUBLIC_SITE_URL?.trim() || DEFAULT_PUBLIC_SITE_URL;
  const localBindings = createLocalCloudflareBindings({
    siteUrl: canonicalSiteUrl,
    seed: true,
  });

  const workerApp = createWorkerApp({
    customTokenVerifier: verifyClaimedToken,
    isAuthInitialized,
  });

  const buildWorkerEnv = (): Env => ({
    DB: localBindings.DB,
    KV: localBindings.KV,
    R2: localBindings.R2,
    ADMIN_TOKEN: process.env.ADMIN_TOKEN,
    WEBHOOK_SIGNING_SECRET: process.env.WEBHOOK_SIGNING_SECRET,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    YOUTUBE_API_KEY: process.env.YOUTUBE_API_KEY,
    ALLOWED_ADMIN_EMAIL: process.env.ALLOWED_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL,
    ENVIRONMENT: IS_PROD ? 'production' : 'development',
    PUBLIC_SITE_URL: canonicalSiteUrl,
    CF_ACCESS_TEAM_DOMAIN: process.env.CF_ACCESS_TEAM_DOMAIN,
    CF_ACCESS_AUD: process.env.CF_ACCESS_AUD,
    AI_DAILY_LIMIT: process.env.AI_DAILY_LIMIT || '200',
    AI_HOURLY_LIMIT: process.env.AI_HOURLY_LIMIT || '30',
    GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-helium',
  });

  app.post('/api/auth/setup', express.json(), (req, res) => {
    const env = buildWorkerEnv();
    if (env.ADMIN_TOKEN?.trim()) {
      res.status(409).json({
        ok: false,
        error: {
          code: 'ALREADY_CONFIGURED',
          message: 'ADMIN_TOKEN đã được cấu hình trong biến môi trường.',
        },
      });
      return;
    }

    if (claimedTokenHash) {
      res.status(409).json({
        ok: false,
        error: {
          code: 'ALREADY_CLAIMED',
          message: 'Admin Token phiên preview đã được thiết lập.',
        },
      });
      return;
    }

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (token.length < 6) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Admin Token cần tối thiểu 6 ký tự.',
        },
      });
      return;
    }

    claimedTokenSalt = crypto.randomBytes(16).toString('hex');
    claimedTokenHash = hashTokenScrypt(token, claimedTokenSalt);

    res.status(201).json({
      ok: true,
      data: {
        authenticated: true,
        admin: {
          email: env.ALLOWED_ADMIN_EMAIL,
          source: 'admin-token',
          verifiedAt: new Date().toISOString(),
        },
      },
    });
  });

  const handleWorkerBridge = async (
    req: express.Request,
    res: express.Response,
  ) => {
    const protocol = req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    const fullUrl = `${protocol}://${host}${req.originalUrl}`;

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const item of value) headers.append(key, item);
      } else if (typeof value === 'string') {
        headers.set(key, value);
      }
    }

    let body: Uint8Array | undefined;
    if (!['GET', 'HEAD'].includes(req.method)) {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      if (chunks.length > 0) {
        body = new Uint8Array(Buffer.concat(chunks));
      }
    }

    const webRequest = new Request(fullUrl, {
      method: req.method,
      headers,
      body: body ? (body as BodyInit) : undefined,
    });

    const response = await workerApp.fetch(webRequest, buildWorkerEnv());
    res.status(response.status);
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    res.send(buffer);
  };

  app.all('/api/*', handleWorkerBridge);
  app.get('/llms.txt', handleWorkerBridge);
  app.get('/llms-full.txt', handleWorkerBridge);
  app.get('/sitemap.xml', handleWorkerBridge);
  app.get('/robots.txt', handleWorkerBridge);
  app.get('/video/:slug', handleWorkerBridge);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ytseogep dev server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
