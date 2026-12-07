import {
  compareAktuelWithMarket,
  getAktuelBrochures,
  getAktuelCacheSummary,
  getAktuelCalendar,
  getWeeklyCatalogSummary,
  scanAktuelShoppingList,
  searchAktuelProducts,
} from './aktuelClient.ts';
import { z } from 'zod';
import { AKTUEL_MCP_RESOURCES, AKTUEL_MCP_TOOLS } from './definitions.ts';
import type {
  McpResourceDefinition,
  McpToolDefinition,
} from './types.ts';

export { AKTUEL_MCP_RESOURCES, AKTUEL_MCP_TOOLS };

export function listMcpTools(): McpToolDefinition[] {
  return AKTUEL_MCP_TOOLS;
}

export function listMcpResources(): McpResourceDefinition[] {
  return AKTUEL_MCP_RESOURCES;
}

export async function readMcpResource(uri: string) {
  if (uri === 'mcp://aktuel/server/info') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              service: 'Aktuel-MCP',
              markets: ['bim', 'a101', 'sok'],
              sources: {
                bim: 'https://www.bim.com.tr/Categories/100/aktuel-urunler.aspx',
                a101: 'https://aktuel-urunler.com/a101-aktuel-urunler/',
                sok: 'https://www.sokmarket.com.tr + https://aktuel-urunler.com/sok/',
              },
              cacheTtlMinutes: 30,
              tools: AKTUEL_MCP_TOOLS.map((t) => t.name),
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (uri === 'mcp://aktuel/takvim/bu-hafta') {
    const calendar = await getAktuelCalendar({});
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(calendar, null, 2),
        },
      ],
    };
  }

  if (uri === 'mcp://aktuel/marketler/durum') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(getAktuelCacheSummary(), null, 2),
        },
      ],
    };
  }

  return {
    contents: [
      {
        uri,
        mimeType: 'text/plain',
        text: `Bilinmeyen MCP kaynağı: ${uri}`,
      },
    ],
  };
}

const MARKETS = ['hepsi', 'bim', 'a101', 'sok'] as const;
const CATEGORIES = [
  'hepsi',
  'elektronik',
  'mutfak',
  'kamp',
  'ev_yasam',
  'yapi_oto',
  'oyuncak',
  'giyim',
  'gida',
  'diger',
] as const;
const TIMINGS = ['hepsi', 'aktif', 'yaklasan'] as const;
const DAYS = ['hepsi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi', 'pazar'] as const;

// LLM istemcileri bazen "true" / "10" gibi string değerler gönderir; bunları tolere et.
const looseBool = z.preprocess(
  (v) => (v === 'true' ? true : v === 'false' ? false : v),
  z.boolean(),
);
const intIn = (min: number, max: number) => z.coerce.number().int().transform((n) => Math.min(max, Math.max(min, n)));
const market = z.enum(MARKETS).default('hepsi');

const TOOL_SCHEMAS = {
  aktuel_bu_hafta: z.object({
    market,
    onlyActiveOrUpcoming: looseBool.default(true),
    limitPerMarket: intIn(5, 250).default(60),
    forceRefresh: looseBool.default(false),
  }),
  aktuel_urun_ara: z
    .object({
      query: z.string().trim().max(200).default(''),
      market,
      category: z.enum(CATEGORIES).optional(),
      kategori: z.enum(CATEGORIES).optional(),
      sortBy: z.enum(['relevance', 'lowest_price', 'highest_price']).default('relevance'),
      timing: z.enum(TIMINGS).default('hepsi'),
      limit: intIn(1, 250).default(50),
    })
    .transform(({ kategori, category, ...rest }) => ({ ...rest, category: category ?? kategori ?? 'hepsi' })),
  aktuel_kategori: z.object({
    kategori: z.enum(CATEGORIES).default('elektronik'),
    market,
    sortBy: z.enum(['relevance', 'lowest_price', 'highest_price']).default('lowest_price'),
    limit: intIn(1, 250).default(60),
  }),
  aktuel_takvim: z.object({
    market,
    gun: z.enum(DAYS).default('hepsi'),
    durum: z.enum(TIMINGS).default('hepsi'),
  }),
  aktuel_liste_tara: z.object({
    items: z
      .union([z.array(z.coerce.string()), z.string().transform((s) => s.split(','))])
      .transform((arr) => arr.map((x) => x.trim()).filter(Boolean))
      .pipe(z.array(z.string().max(200)).min(1, 'En az bir ürün gerekli.').max(50, 'En fazla 50 ürün taranabilir.')),
    market,
  }),
  aktuel_brosurler: z.object({
    market,
    forceRefresh: looseBool.default(false),
  }),
  aktuel_piyasa_karsilastir: z.object({
    query: z.string().trim().min(1, 'query boş olamaz.').max(200),
    market,
  }),
} as const;

type ToolName = keyof typeof TOOL_SCHEMAS;

export class ToolArgumentError extends Error {
  issues: Array<{ path: string; message: string }>;
  constructor(toolName: string, issues: Array<{ path: string; message: string }>) {
    super(
      `${toolName} için geçersiz parametre: ` + issues.map((i) => `${i.path || '(kök)'}: ${i.message}`).join('; '),
    );
    this.name = 'ToolArgumentError';
    this.issues = issues;
  }
}

export function parseToolArgs<T extends ToolName>(toolName: T, args: unknown): z.output<(typeof TOOL_SCHEMAS)[T]> {
  const result = TOOL_SCHEMAS[toolName].safeParse(args ?? {});
  if (!result.success) {
    throw new ToolArgumentError(
      toolName,
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data as z.output<(typeof TOOL_SCHEMAS)[T]>;
}

function ok(tool: string, data: object) {
  const payload = { tool, ...data };
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload as Record<string, unknown>,
  };
}

export async function executeMcpTool(
  toolName: string,
  args: Record<string, unknown> = {},
): Promise<{
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
}> {
  try {
    switch (toolName) {
      case 'aktuel_bu_hafta': {
        const a = parseToolArgs(toolName, args);
        return ok(toolName, await getWeeklyCatalogSummary(a));
      }
      case 'aktuel_urun_ara': {
        const a = parseToolArgs(toolName, args);
        return ok(toolName, await searchAktuelProducts(a));
      }
      case 'aktuel_kategori': {
        const { kategori, ...rest } = parseToolArgs(toolName, args);
        return ok(toolName, await searchAktuelProducts({ category: kategori, ...rest }));
      }
      case 'aktuel_takvim': {
        const { market, gun, durum } = parseToolArgs(toolName, args);
        return ok(toolName, await getAktuelCalendar({ market, day: gun, timing: durum }));
      }
      case 'aktuel_liste_tara': {
        const a = parseToolArgs(toolName, args);
        return ok(toolName, await scanAktuelShoppingList(a));
      }
      case 'aktuel_brosurler': {
        const a = parseToolArgs(toolName, args);
        return ok(toolName, await getAktuelBrochures(a));
      }
      case 'aktuel_piyasa_karsilastir': {
        const a = parseToolArgs(toolName, args);
        return ok(toolName, await compareAktuelWithMarket(a));
      }
      default: {
        const unknownPayload = { error: `Bilinmeyen MCP aracı: ${toolName}` };
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify(unknownPayload, null, 2) }],
          structuredContent: unknownPayload,
        };
      }
    }
  } catch (err) {
    const errorPayload: Record<string, unknown> = {
      tool: toolName,
      error: err instanceof Error ? err.message : 'Aktüel MCP araç hatası',
    };
    if (err instanceof ToolArgumentError) errorPayload.issues = err.issues;
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(errorPayload, null, 2) }],
      structuredContent: errorPayload,
    };
  }
}
