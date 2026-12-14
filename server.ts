import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAkakceCacheSummary } from './src/mcp/akakceClient.ts';
import { getAktuelCacheSummary } from './src/mcp/aktuelClient.ts';
import { listMcpResources, listMcpTools } from './src/mcp/tools.ts';
import { dispatch } from './src/mcp/dispatch.ts';
import {
  BrochureVisionError,
  locateProductsInBrochure,
  type BrochureCandidateProduct,
} from './src/server/brochureVision.ts';
import { isHostAllowed } from './src/server/urlSafety.ts';
import { getRecentParserWarnings } from './src/utils/parserHealth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SERVER_STARTED_AT = Date.now();

const MAX_BROCHURE_PAGES = 40;
const MAX_CANDIDATES = 300;

const httpUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((u) => /^https?:\/\//i.test(u), 'http(s) adresi olmalı.');

const locateProductsSchema = z.object({
  imageUrl: httpUrl,
  pageImages: z.array(httpUrl).max(MAX_BROCHURE_PAGES).optional(),
  targetProductId: z.string().max(200).optional(),
  targetProductTitle: z.string().max(500).optional(),
  candidates: z
    .array(
      z.object({
        id: z.string().max(200),
        title: z.string().max(500),
        priceFormatted: z.string().max(50).optional(),
      }),
    )
    .max(MAX_CANDIDATES)
    .optional(),
});

function hostOf(u: string): string {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
}

function envInt(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback;
}

async function startServer() {
  const app = express();
  // Ters vekil (Cloud Run, Vercel, Nginx) arkasında gerçek istemci IP'si için.
  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
  }
  app.use(express.json({ limit: '256kb' }));

  // Gemini çağrısı yapan uç nokta pahalı: IP başına dakikada varsayılan 10 istek.
  const visionLimiter = rateLimit({
    windowMs: 60_000,
    limit: envInt('BROSUR_RATE_LIMIT_PER_MIN', 10),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Çok fazla istek. Lütfen bir dakika sonra tekrar deneyin.', code: 'RATE_LIMITED' },
  });

  // MCP uç noktası dış sitelere istek atıyor: IP başına dakikada varsayılan 60 istek.
  const mcpLimiter = rateLimit({
    windowMs: 60_000,
    limit: envInt('MCP_RATE_LIMIT_PER_MIN', 60),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        jsonrpc: '2.0',
        id: (req.body as { id?: unknown } | undefined)?.id ?? null,
        error: { code: -32000, message: 'Çok fazla istek. Lütfen bir dakika sonra tekrar deneyin.' },
      });
    },
  });

  app.get('/api/health', (_req, res) => {
    const cache = getAktuelCacheSummary();
    res.json({
      status: 'ok',
      service: 'Akakce-MCP',
      targetSite: 'akakce.com · bim.com.tr · a101 · sokmarket.com.tr',
      protocolVersion: '2025-03-26',
      toolsRegistered: listMcpTools().length,
      resourcesRegistered: listMcpResources().length,
      marketsCache: cache.markets,
      akakceCache: getAkakceCacheSummary(),
      parserWarnings: getRecentParserWarnings(),
      uptimeSeconds: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
      checkedAt: new Date().toISOString(),
    });
  });

  app.post('/api/brochures/locate-products', visionLimiter, async (req, res) => {
    const parsed = locateProductsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Geçersiz istek gövdesi.',
        code: 'INVALID_REQUEST',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }

    const body = parsed.data;
    const imageUrl = body.imageUrl;
    const pageImages = body.pageImages;

    // Ucuz ön kontrol: izinli olmayan alan adlarını DNS'e bile gitmeden reddet.
    const rejectedHost = [imageUrl, ...(pageImages ?? [])].map(hostOf).find((h) => !h || !isHostAllowed(h));
    if (rejectedHost !== undefined) {
      res.status(400).json({
        error: `İzin verilmeyen broşür görsel alan adı: ${rejectedHost || '(geçersiz)'}`,
        code: 'UNSAFE_URL',
      });
      return;
    }

    try {
      const result = await locateProductsInBrochure({
        imageUrl,
        pageImages,
        targetProductId: body.targetProductId,
        targetProductTitle: body.targetProductTitle,
        candidates: body.candidates as BrochureCandidateProduct[] | undefined,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof BrochureVisionError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Broşür görseli analiz edilemedi.',
        code: 'GEMINI_API_ERROR',
      });
    }
  });

  app.get('/mcp', (_req, res) => {
    res.json({
      name: 'akakce-mcp',
      version: '1.0.0',
      targetSite: 'akakce.com · bim.com.tr · a101 · sokmarket.com.tr',
      protocol: 'Model Context Protocol (JSON-RPC 2.0 over HTTP)',
      endpoint: '/mcp',
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
      },
      tools: listMcpTools().map((t) => ({ name: t.name, description: t.description })),
    });
  });

  app.post('/mcp', mcpLimiter, async (req, res) => {
    const { status, data } = await dispatch(req.body, req.headers['mcp-protocol-version']);
    if (data) res.status(status).json(data);
    else res.status(status).end();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Akakce-MCP server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Akakce-MCP server:', err);
  process.exit(1);
});
