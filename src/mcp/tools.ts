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
import {
  autocompleteAkakce,
  getAkakceCacheSummary,
  getAkakceProductDetails,
  searchAkakce,
} from './akakceClient.ts';
import { AKAKCE_MCP_RESOURCES, AKAKCE_MCP_TOOLS } from './akakceDefinitions.ts';
import { AKTUEL_MCP_RESOURCES, AKTUEL_MCP_TOOLS } from './definitions.ts';
import type {
  McpResourceDefinition,
  McpToolDefinition,
} from './types.ts';

export { AKAKCE_MCP_RESOURCES, AKAKCE_MCP_TOOLS, AKTUEL_MCP_RESOURCES, AKTUEL_MCP_TOOLS };

const ALL_TOOLS: McpToolDefinition[] = [...AKAKCE_MCP_TOOLS, ...AKTUEL_MCP_TOOLS];
const ALL_RESOURCES: McpResourceDefinition[] = [...AKAKCE_MCP_RESOURCES, ...AKTUEL_MCP_RESOURCES];

export function listMcpTools(): McpToolDefinition[] {
  return ALL_TOOLS;
}

export function listMcpResources(): McpResourceDefinition[] {
  return ALL_RESOURCES;
}

export async function readMcpResource(uri: string) {
  if (uri === 'mcp://akakce/server/info') {
    return {
      contents: [
        {
          uri,
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              service: 'Akakce-MCP',
              targetDomain: 'https://www.akakce.com',
              autocompleteEndpoint: 'https://api6.akakce.com/autocomplete',
              cacheTtlSeconds: 300,
              tools: AKAKCE_MCP_TOOLS.map((t) => t.name),
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (uri === 'mcp://akakce/cache/recent') {
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(getAkakceCacheSummary(), null, 2) }],
    };
  }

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

const akakceSort = z.enum(['popularity', 'lowest_price', 'highest_price']).default('popularity');
const productRef = z.string().trim().min(1, 'productUrlOrId boş olamaz.').max(500);

const TOOL_SCHEMAS = {
  akakce_search: z.object({
    query: z.string().trim().min(1, 'query boş olamaz.').max(200),
    sortBy: akakceSort,
    page: intIn(1, 1000).default(1),
    limit: intIn(1, 2500).default(50),
    fetchAll: looseBool.default(false),
    startAkakcePage: intIn(1, 1000).default(1),
    forceRefresh: looseBool.default(false),
  }),
  akakce_get_product_offers: z.object({ productUrlOrId: productRef, forceRefresh: looseBool.default(false) }),
  akakce_get_price_history: z.object({ productUrlOrId: productRef, forceRefresh: looseBool.default(false) }),
  akakce_autocomplete: z.object({ query: z.string().trim().max(200).default('') }),
  akakce_compare_product_prices: z.object({
    query: z.string().trim().min(1, 'query boş olamaz.').max(200),
    topProducts: intIn(1, 5).default(3),
    sortBy: akakceSort,
  }),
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
      case 'akakce_search': {
        const a = parseToolArgs(toolName, args);
        return ok(toolName, await searchAkakce(a));
      }
      case 'akakce_get_product_offers': {
        const { productUrlOrId, forceRefresh } = parseToolArgs(toolName, args);
        const d = await getAkakceProductDetails(productUrlOrId, { forceRefresh });
        return ok(toolName, {
          productId: d.productId,
          title: d.title,
          category: d.category,
          akakceUrl: d.akakceUrl,
          imageUrl: d.imageUrl,
          lowestPriceTry: d.lowestPriceTry,
          highestListedPriceTry: d.highestListedPriceTry,
          offerCount: d.offerCount,
          ratingValue: d.ratingValue,
          ratingCount: d.ratingCount,
          fromCache: d.fromCache,
          fetchedAt: d.fetchedAt,
          offers: d.offers,
          specs: d.specs,
          variants: d.variants,
          similarProducts: d.similarProducts,
        });
      }
      case 'akakce_get_price_history': {
        const { productUrlOrId, forceRefresh } = parseToolArgs(toolName, args);
        const d = await getAkakceProductDetails(productUrlOrId, { forceRefresh });
        const prices = d.priceHistory.map((r) => r.lowestPriceTry);
        return ok(toolName, {
          productId: d.productId,
          title: d.title,
          akakceUrl: d.akakceUrl,
          currentLowestTry: d.lowestPriceTry,
          minRecordedTry: prices.length > 0 ? Math.min(...prices) : d.lowestPriceTry,
          maxRecordedTry: prices.length > 0 ? Math.max(...prices) : d.lowestPriceTry,
          historyCount: d.priceHistory.length,
          fromCache: d.fromCache,
          fetchedAt: d.fetchedAt,
          priceHistory: d.priceHistory,
        });
      }
      case 'akakce_autocomplete': {
        const { query } = parseToolArgs(toolName, args);
        return ok(toolName, await autocompleteAkakce(query));
      }
      case 'akakce_compare_product_prices': {
        const { query, topProducts, sortBy } = parseToolArgs(toolName, args);
        const search = await searchAkakce({ query, sortBy, limit: Math.max(12, topProducts * 3) });
        const comparable = search.products.filter((p) => p.hasDetailPage).slice(0, topProducts);
        const items = await Promise.all(
          comparable.map(async (prod) => {
            try {
              const detail = await getAkakceProductDetails(prod.akakceUrl);
              return {
                productId: prod.productId,
                title: detail.title || prod.title,
                akakceUrl: prod.akakceUrl,
                imageUrl: prod.imageUrl,
                lowestPriceTry: detail.lowestPriceTry || prod.lowestPriceTry,
                offerCount: detail.offerCount || prod.offerCount,
                cheapestOffer: detail.offers[0] ?? null,
                topOffers: detail.offers.slice(0, 5),
              };
            } catch (err) {
              return {
                productId: prod.productId,
                title: prod.title,
                akakceUrl: prod.akakceUrl,
                imageUrl: prod.imageUrl,
                lowestPriceTry: prod.lowestPriceTry,
                offerCount: prod.offerCount,
                cheapestOffer: null,
                topOffers: [],
                error: err instanceof Error ? err.message : 'Detay alınamadı',
              };
            }
          }),
        );
        return ok(toolName, { query, searchUrl: search.searchUrl, comparedCount: items.length, items });
      }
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
