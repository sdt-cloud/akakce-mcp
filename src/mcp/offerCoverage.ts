import { z } from 'zod';
import { AkakceError, classifyError, type AkakceErrorCode, type AkakceWarningCode } from './akakceErrors.ts';
import type { AkakceSellerOffer, MarketPrice } from './types.ts';

const row = z.object({
  pgCode: z.number().int().positive(), vdCode: z.number().int().positive(),
  vdName: z.string().trim().min(1), pgName: z.string(), price: z.number().positive(),
  pgNick: z.string().nullish(), stock: z.number().nullish(), shipPrice: z.number().nullish(),
  deliveryText: z.string().nullish(), sloganText: z.string().nullish(), lastUpdateText: z.string().nullish(),
  params: z.object({ p: z.number().int().positive().optional() }).optional(),
});
type Row = z.infer<typeof row>;

const componentList = z.object({
  r: z.literal(0),
  result: z.object({ components: z.array(z.object({ type: z.string(), data: z.unknown() })) }),
});
const filterSchema = z.object({
  info: z.object({ prCode: z.number(), totalPgCount: z.number().int().nonnegative() }),
  vendors: z.array(z.object({ vdCode: z.number().int().positive(), count: z.number() })).default([]),
});

// Astro serializes properties as [type, value]. Read only data, never execute page scripts.
function unwrap(value: unknown, depth = 0): unknown {
  if (depth > 20) throw new Error('Derin veri');
  if (Array.isArray(value)) {
    const [kind, data] = value;
    if (kind === 1 && Array.isArray(data)) return data.map(v => unwrap(v, depth + 1));
    return kind === 0 ? unwrap(data, depth + 1) : undefined;
  }
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unwrap(v, depth + 1)]));
}

function component(html: string, name: string) {
  const tag = Array.from(html.matchAll(/<astro-island\b[^>]*>/gi), m => m[0])
    .find(t => t.includes('/' + name + '.') || t.includes('component-export="' + name + '"'));
  const props = tag?.match(/\sprops="([^"]+)"/)?.[1];
  if (!props) return;
  try {
    return unwrap(JSON.parse(props.replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))) as Record<string, unknown>;
  } catch { return; }
}

function validatedRows(data: unknown) {
  if (!Array.isArray(data)) return [];
  return data.flatMap(raw => {
    const parsed = row.safeParse(raw);
    return parsed.success ? [parsed.data] : [];
  });
}

function readExpansion(raw: unknown, productId: string) {
  const envelope = componentList.safeParse(raw);
  if (!envelope.success) throw new AkakceError('PARSE_ERROR', 'Teklif yanıtı okunamadı.');
  const parts = envelope.data.result.components;
  const info = filterSchema.array().safeParse(parts.find(c => c.type === 'filter')?.data);
  const filter = info.success ? info.data[0] : undefined;
  if (!filter || String(filter.info.prCode) !== productId) {
    throw new AkakceError(filter ? 'PRODUCT_MISMATCH' : 'PARSE_ERROR', 'Teklif listesi doğrulanamadı.');
  }
  const rows = validatedRows(parts.find(c => c.type === 'pgList')?.data);
  if (!rows.length) throw new AkakceError('PARSE_ERROR', 'Ek teklifler okunamadı.');
  return { rows, filter };
}

function toOffer(r: Row): AkakceSellerOffer {
  const shipping = r.shipPrice != null && r.shipPrice >= 0 ? r.shipPrice : undefined;
  const nick = r.pgNick?.trim();
  return {
    offerId: String(r.pgCode), variantProductId: r.params?.p ? String(r.params.p) : undefined,
    rank: 0, isCheapest: false, marketplace: r.vdName,
    sellerName: nick && !/^\d{1,2}[,.]\d$/.test(nick) ? nick : r.vdName,
    sellerTitle: r.pgName, priceTry: r.price, priceFormatted: r.price.toLocaleString('tr-TR') + ' TL',
    shippingTry: shipping, totalTry: shipping === undefined ? undefined : Math.round((r.price + shipping) * 100) / 100,
    shippingInfo: shipping === undefined ? 'Kargo bilgisi satıcıda' :
      shipping === 0 ? 'Ücretsiz kargo' : shipping.toLocaleString('tr-TR') + ' TL kargo',
    isFreeShipping: shipping === 0, campaignNote: r.sloganText ?? '',
    stockText: r.stock == null ? 'Stok adedi belirtilmedi' : r.stock > 0 ? 'Stokta ' + r.stock + ' adet' : 'Stok yok',
    shippingEta: r.deliveryText ?? '', updatedAgo: r.lastUpdateText ?? '',
  };
}

function readMarket(html: string, warnings: AkakceWarningCode[]): MarketPrice[] {
  const data = component(html, 'MarketPrices')?.data;
  const prices = new Map<string, MarketPrice>();
  if (Array.isArray(data)) for (const item of data) {
    if (typeof item?.vdName !== 'string' || !item.vdName.trim() || !Number.isFinite(item.price) || item.price <= 0) continue;
    prices.set(item.vdName, { store: item.vdName, priceTry: item.price, stock: 'unknown',
      redirectable: item.isNotRedirectable !== true });
  }
  // Fallback for server-rendered pages without component props.
  const list = html.match(/<ul\b[^>]*\bid=["']MP_[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)?.[1] ?? '';
  for (const [, li] of list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const store = li.match(/<img\b[^>]*\balt=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&');
    const price = li.replace(/<[^>]+>/g, '').match(/([-−]?[\d.]+(?:,\d+)?)\s*TL/i)?.[1];
    const priceTry = Number(price?.replace(/\./g, '').replace(',', '.'));
    if (store && priceTry > 0 && !prices.has(store)) {
      prices.set(store, { store, priceTry, stock: 'unknown', redirectable: !/\bnotRedirect\b/.test(li) });
    }
  }
  const expected = Array.isArray(data) ? data.length : 0;
  const broken = !Array.isArray(data) && /\/MarketPrices\./.test(html);
  if (expected > prices.size || (!prices.size && (broken || list.trim()))) warnings.push('MARKET_PARSE_ERROR');
  return [...prices.values()].sort((a, b) => a.priceTry - b.priceTry);
}

export async function collectOffers(html: string, productId: string, fallback: AkakceSellerOffer[],
  load: (url: string) => Promise<unknown>) {
  const warnings: AkakceWarningCode[] = [];
  const marketPrices = readMarket(html, warnings);
  const props = component(html, 'PgViewContent');
  const meta = z.object({ code: z.number(), countOfPrCode: z.number().int().nonnegative().optional(),
    ctMaxInstCount: z.number().int().nonnegative().optional() }).safeParse(props?.metadata);
  if (meta.success && String(meta.data.code) !== productId) {
    throw new AkakceError('PRODUCT_MISMATCH', 'Sayfadaki ürün kodu istenen kodla uyuşmuyor.');
  }
  const countText = html.match(/Tüm Fiyatlar\s*(?:<i>)?\s*\((\d+)\)/i)?.[1];
  let reportedOfferCount = countText ? Number(countText) : meta.data?.countOfPrCode ?? null;
  const initial = validatedRows(props?.initialPgList);
  const rows = new Map(initial.map(r => [r.pgCode, r]));
  let expansionError: AkakceErrorCode | undefined;
  const expand = async (vendors: number[] = []) => {
    const q = new URLSearchParams({ prCode: productId, v: '1', sortChar: 'p', hasVdc: 'false',
      flagShippedToday: 'false', flagAuthorizedSellersOnly: 'false', showMore: 'true' });
    for (const code of vendors) q.append('vendorCodes', String(code));
    q.set('ctMaxInstCount', String(meta.data?.ctMaxInstCount ?? 0));
    const result = readExpansion(await load('https://api6.akakce.com/product/pgList?' + q), productId);
    for (const item of result.rows) {
      if (!vendors.length || vendors.includes(item.vdCode)) rows.set(item.pgCode, item);
    }
    return result.filter;
  };
  const more = /\bid=["']SAP["']/.test(html);
  if (/^\d+$/.test(productId) && (more || (reportedOfferCount ?? 0) > Math.max(rows.size, fallback.length))) {
    try {
      const { info, vendors } = await expand();
      if (reportedOfferCount !== null && info.totalPgCount !== reportedOfferCount) {
        warnings.push('OFFER_COUNT_MISMATCH');
      }
      reportedOfferCount = info.totalPgCount;
      // The unfiltered list can cap each marketplace at four offers.
      const seen = new Map<number, number>();
      for (const r of rows.values()) seen.set(r.vdCode, (seen.get(r.vdCode) ?? 0) + 1);
      const missing = vendors.filter(v => v.count > (seen.get(v.vdCode) ?? 0)).map(v => v.vdCode);
      if (missing.length && rows.size < reportedOfferCount) await expand(missing.slice(0, 20));
    } catch (err) {
      expansionError = classifyError(err);
      warnings.push('OFFER_EXPANSION_FAILED');
    }
  }
  const offers = rows.size && rows.size >= fallback.length
    ? [...rows.values()].filter(r => r.stock == null || r.stock > 0).map(toOffer) : fallback;
  offers.sort((a, b) => (a.totalTry ?? a.priceTry) - (b.totalTry ?? b.priceTry));
  offers.forEach((o, i) => { o.rank = i + 1; o.isCheapest = i === 0; });
  if ((reportedOfferCount !== null && reportedOfferCount > offers.length) || expansionError) warnings.push('PARTIAL_OFFERS');
  if (reportedOfferCount !== null && offers.length > reportedOfferCount && !warnings.includes('OFFER_COUNT_MISMATCH')) {
    warnings.push('OFFER_COUNT_MISMATCH');
  }
  if (!offers.length) {
    if (!marketPrices.length && !rows.size && !/fiyat bulunamadı|stok(?:ta)? yok|tükendi|\b0 adet|stok dışı/i.test(html) && reportedOfferCount !== 0) {
      throw new AkakceError(expansionError ?? 'PARSE_ERROR', 'Satıcı listesi okunamadı.');
    }
    warnings.push(marketPrices.length ? 'MARKET_PRICE_ONLY' : 'NO_OFFERS');
  }
  const lowestMarketPriceTry = marketPrices[0]?.priceTry ?? null;
  if (offers.length && lowestMarketPriceTry !== null && lowestMarketPriceTry < Math.min(...offers.map(o => o.priceTry))) {
    warnings.push('PRICE_MISMATCH');
  }
  return { offers, marketPrices, lowestMarketPriceTry, reportedOfferCount, warnings, expansionError, excludedOfferCount: 0 };
}
