import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAkakceCacheSummary } from './src/mcp/akakceClient.ts';
import { getAktuelCacheSummary } from './src/mcp/aktuelClient.ts';
import {
  executeMcpTool,
  listMcpResources,
  listMcpTools,
  readMcpResource,
} from './src/mcp/tools.ts';
import type { JsonRpcRequest, JsonRpcResponse } from './src/mcp/types.ts';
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
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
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
    const body = req.body as Partial<JsonRpcRequest> | undefined;

    if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      const errResp: JsonRpcResponse = {
        jsonrpc: '2.0',
        id: body?.id ?? null,
        error: {
          code: -32600,
          message: 'Geçersiz JSON-RPC 2.0 isteği. { jsonrpc: "2.0", id, method } bekleniyor.',
        },
      };
      res.status(400).json(errResp);
      return;
    }

    const id = body.id ?? null;
    const params = (body.params ?? {}) as Record<string, unknown>;

    try {
      if (body.method === 'initialize') {
        const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0],
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
            },
            serverInfo: {
              name: 'akakce-mcp',
              version: '1.0.0',
            },
          },
        });
        return;
      }

      // JSON-RPC bildirimleri (id'siz, notifications/*) yanıt gövdesi almaz:
      // MCP Streamable HTTP spesifikasyonuna göre 202 Accepted dönülür.
      if (body.method.startsWith('notifications/') || body.id === undefined) {
        res.status(202).end();
        return;
      }

      if (body.method === 'ping') {
        res.json({ jsonrpc: '2.0', id, result: {} });
        return;
      }

      if (body.method === 'tools/list') {
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            tools: listMcpTools(),
          },
        });
        return;
      }

      if (body.method === 'tools/call') {
        const toolName = typeof params.name === 'string' ? params.name : '';
        const toolArgs =
          params.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, unknown>)
            : {};

        if (!toolName) {
          res.status(400).json({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Eksik zorunlu parametre: params.name' },
          });
          return;
        }

        const result = await executeMcpTool(toolName, toolArgs);
        res.json({
          jsonrpc: '2.0',
          id,
          result,
        });
        return;
      }

      if (body.method === 'resources/list') {
        res.json({
          jsonrpc: '2.0',
          id,
          result: {
            resources: listMcpResources(),
          },
        });
        return;
      }

      if (body.method === 'resources/read') {
        const uri = typeof params.uri === 'string' ? params.uri : '';
        if (!uri) {
          res.status(400).json({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Eksik zorunlu parametre: params.uri' },
          });
          return;
        }
        const resourceResult = await readMcpResource(uri);
        res.json({
          jsonrpc: '2.0',
          id,
          result: resourceResult,
        });
        return;
      }

      res.status(404).json({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32601,
          message: `Yöntem bulunamadı: ${body.method}`,
        },
      });
    } catch (err) {
      res.status(500).json({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Sunucu hatası',
        },
      });
    }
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
