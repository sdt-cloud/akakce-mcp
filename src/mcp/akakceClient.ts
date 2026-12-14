import { createProductMatcher } from './productMatch.ts';
import { AkakceError, upstreamError } from './akakceErrors.ts';
import { collectOffers } from './offerCoverage.ts';
import { expandSearchVariants, normalizeTr } from '../utils/aktuelSearch.ts';
import type {
  AkakceAutocompleteGroup,
  AkakcePriceHistoryRow,
  AkakceProductDetails,
  AkakceProductSpec,
  AkakceProductVariant,
  AkakceSearchProduct,
  AkakceSearchResponse,
  AkakceSellerOffer,
  AkakceSortBy,
} from './types.ts';
import { BoundedCache } from '../utils/boundedCache.ts';
import { checkParserOutput } from '../utils/parserHealth.ts';

const AKAKCE_BASE = 'https://www.akakce.com';
const AKAKCE_AC_URL = 'https://api6.akakce.com/autocomplete';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
};

const AKAKCE_HOSTS = new Set(['akakce.com', 'www.akakce.com', 'api6.akakce.com']);
const AKAKCE_MAX_REDIRECTS = 4;

/** Akakçe dışı adreslere (SSRF) istek atılmasını engeller; yönlendirmeleri de doğrular. */
export function assertAkakceUrl(target: string | URL): URL {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    throw new AkakceError('INVALID_ARGUMENT', 'Geçersiz Akakçe adresi.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !AKAKCE_HOSTS.has(url.hostname)) {
    throw new AkakceError('INVALID_ARGUMENT', 'Yalnızca HTTPS Akakçe adresleri (akakce.com) destekleniyor.');
  }
  return url;
}

async function fetchAkakce(target: string, options: RequestInit): Promise<Response> {
  let url = assertAkakceUrl(target);
  for (let redirects = 0; redirects <= AKAKCE_MAX_REDIRECTS; redirects += 1) {
    const response = await fetch(url, { ...options, redirect: 'manual' });
    const location = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      // fetch'in otomatik takip ettiği durumlarla uyum için son URL'yi işaretle.
      Object.defineProperty(response, 'url', { value: url.toString() });
      return response;
    }
    await response.body?.cancel();
    url = assertAkakceUrl(new URL(location, url));
  }
  throw new AkakceError('UPSTREAM_HTTP_ERROR', 'Akakçe yönlendirme sınırına ulaşıldı.');
}

// Collapse simultaneous cache misses, including retries. Never retain a settled promise.
function singleFlight<T>() {
  const active = new Map<string, Promise<T>>();
  return (key: string, load: () => Promise<T>) => {
    const pending = active.get(key);
    if (pending) return pending;
    const task = load().finally(() => active.delete(key));
    active.set(key, task);
    return task;
  };
}
const loadPage = singleFlight<SinglePageResult>();
const loadProduct = singleFlight<AkakceProductDetails>();
const loadSuggestions = singleFlight<AkakceAutocompleteGroup[]>();

const CACHE_TTL_MS = 1000 * 60 * 5; // 5 minutes
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const byExpiresAt = (v: { expiresAt: number }) => v.expiresAt;
const SEARCH_CACHE = new BoundedCache<string, { expiresAt: number; data: AkakceSearchResponse }>({
  maxEntries: 500,
  getExpiresAt: byExpiresAt,
});
const DETAIL_CACHE = new BoundedCache<string, { expiresAt: number; data: AkakceProductDetails }>({
  maxEntries: 500,
  getExpiresAt: byExpiresAt,
});
// Ürün ID → URL eşlemesi süresiz tutulur ama boyutu sınırlıdır.
const PRODUCT_URL_BY_ID = new BoundedCache<string, { title: string; akakceUrl: string; updatedAt: string }>({
  maxEntries: 5000,
});

function decodeHtml(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTurkishTry(raw: string): number {
  const cleaned = raw.replace(/\s/g, '').match(/[-−]?\d[\d.,]*/)?.[0];
  if (!cleaned || !/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/.test(cleaned)) return 0;
  // Format like 28.899,00 or 28.899
  if (/\d\.\d{3}/.test(cleaned) || cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const val = parseFloat(normalized);
    return Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
  }
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? Number(val.toFixed(2)) : 0;
}

function formatTry(val: number): string {
  return `${val.toLocaleString('tr-TR', {
    minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
    maximumFractionDigits: 2,
  })} TL`;
}

function resolveAkakceUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return AKAKCE_BASE;
  if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith('//')) {
    return `https:${pathOrUrl}`;
  }
  return `${AKAKCE_BASE}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

function extractProductIdFromUrl(url: string): string {
  const match = url.match(/(?:,|%2c)(\d+)\.html$/i);
  return match?.[1] ?? '';
}

function decodeUrlAttr(raw: string): string {
  return raw.replace(/&amp;/g, '&').trim();
}

interface ParsedPagerInfo {
  currentPage: number;
  totalPages: number;
  hasPrevPage: boolean;
  hasNextPage: boolean;
  prevPageUrl: string | null;
  nextPageUrl: string | null;
}

function parsePagerHtml(html: string, requestedPage: number): ParsedPagerInfo {
  const pagerMatch = html.match(/<p[^>]*class=["'][^"']*pager_v9[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
  const pagerHtml = pagerMatch?.[1] ?? '';
  if (!pagerHtml) {
    return {
      currentPage: requestedPage,
      totalPages: requestedPage,
      hasPrevPage: requestedPage > 1,
      hasNextPage: false,
      prevPageUrl: null,
      nextPageUrl: null,
    };
  }

  const activeMatch = pagerHtml.match(/<span[^>]*class=["'][^"']*\ba\b[^"']*["'][^>]*>(\d+)<\/span>/i);
  const currentPage = activeMatch?.[1] ? parseInt(activeMatch[1], 10) : requestedPage;

  let maxPage = currentPage;
  for (const m of pagerHtml.matchAll(/title=["']Sayfa\s+(\d+)["']/gi)) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxPage) maxPage = n;
  }

  const nextHref =
    pagerHtml.match(/<a[^>]*title=["']Sonraki["'][^>]*href=["']([^"']+)["']/i)?.[1] ??
    pagerHtml.match(/<a[^>]*href=["']([^"']+)["'][^>]*title=["']Sonraki["']/i)?.[1] ??
    null;

  const prevHref =
    pagerHtml.match(/<a[^>]*title=["']Önceki["'][^>]*href=["']([^"']+)["']/i)?.[1] ??
    pagerHtml.match(/<a[^>]*href=["']([^"']+)["'][^>]*title=["']Önceki["']/i)?.[1] ??
    null;

  const nextPageUrl = nextHref ? resolveAkakceUrl(decodeUrlAttr(nextHref)) : null;
  const prevPageUrl = prevHref ? resolveAkakceUrl(decodeUrlAttr(prevHref)) : null;

  return {
    currentPage,
    totalPages: Math.max(maxPage, nextPageUrl ? currentPage + 1 : currentPage),
    hasPrevPage: Boolean(prevPageUrl) || currentPage > 1,
    hasNextPage: Boolean(nextPageUrl) || currentPage < maxPage,
    prevPageUrl,
    nextPageUrl,
  };
}

function getAkakceSortCode(sortBy: AkakceSortBy): number {
  if (sortBy === 'lowest_price') return 2;
  if (sortBy === 'highest_price') return 4;
  return 1;
}

function buildCategoryPageUrl(baseUrl: string, targetPage: number, sortBy: AkakceSortBy): string {
  const url = new URL(baseUrl);
  const sortCode = getAkakceSortCode(sortBy);
  url.searchParams.delete('s');
  const cleanPath = url.pathname.replace(/(?:,\d+(?:,\d+)?)?\.html$/i, '');
  if (sortCode !== 1) {
    url.pathname = `${cleanPath},${targetPage},${sortCode}.html`;
  } else if (targetPage > 1) {
    url.pathname = `${cleanPath},${targetPage}.html`;
  } else {
    url.pathname = `${cleanPath}.html`;
  }
  return url.toString();
}

function parseSearchListHtml(html: string, queryForFallbackUrl: string): AkakceSearchProduct[] {
  // The page can display recommendations even when the query has no matches.
  if (/için herhangi bir ürün bulunamadı|Aşağıdaki ürünler ilginizi çekebilir/i.test(html)) return [];
  const listMatch =
    html.match(/<ul[^>]*id=["']APL["'][^>]*>([\s\S]*?)<\/ul>/i) ??
    html.match(/<ul[^>]*id=["']CPL["'][^>]*>([\s\S]*?)<\/ul>/i);

  const listHtml = listMatch?.[1] ?? html;
  const items = listHtml.split(/<li\b/i).slice(1);
  const products: AkakceSearchProduct[] = [];
  const seenIds = new Set<string>();

  for (const rawItem of items) {
    const liChunk = rawItem.split('</li>')[0] ?? rawItem;
    const prMatch = liChunk.match(/data-pr=["'](\d+)["']/i);
    if (!prMatch?.[1]) continue;
    const productId = prMatch[1];
    if (seenIds.has(productId)) continue;

    const hrefMatch = liChunk.match(/<a[^>]+href=["']([^"']+)["'][^>]*>/i);
    const titleMatch =
      liChunk.match(/<h3[^>]*class=["'][^"']*pn_v8[^"']*["'][^>]*>([\s\S]*?)<\/h3>/i) ??
      liChunk.match(/<a[^>]+title=["']([^"']+)["']/i);

    const href = hrefMatch?.[1] ?? '';
    const title = decodeHtml(titleMatch?.[1] ?? '');
    if (!title) continue;

    // Parse price span strictly before any nested trailing <span> (e.g. "+14 FİYAT" / "TEK FİYAT")
    const ptMatch =
      liChunk.match(/<span[^>]*class=["'][^"']*pt_v[89][^"']*["'][^>]*>((?:(?!<span\b)[\s\S])*)/i) ??
      liChunk.match(/<span[^>]*class=["'][^"']*pt_v[89][^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

    const rawPriceText = decodeHtml(ptMatch?.[1] ?? '');
    const lowestPriceTry = parseTurkishTry(rawPriceText);
    if (lowestPriceTry <= 0) continue;

    const mkMatch = liChunk.match(/data-mk=["']([^"']*)["']/i);
    const cpMatch = liChunk.match(/data-cp=["'](\d+)["']/i);
    const fcMatch = liChunk.match(/data-fc=["'](\d+)["']/i);
    const imgMatch = liChunk.match(/<img[^>]+src=["']([^"']+)["']/i);
    const discMatch = liChunk.match(/<span[^>]*class=["'][^"']*db_v9[^"']*["'][^>]*>[\s\S]*?%(\d+)/i);

    const colors: string[] = [];
    for (const cm of liChunk.matchAll(/class=["'][^"']*c_bx_v8[^"']*["'][^>]*title=["']([^"']+)["']/gi)) {
      const c = decodeHtml(cm[1]);
      if (c && !colors.includes(c)) colors.push(c);
    }

    const brandRaw = decodeHtml(mkMatch?.[1] ?? '');
    const brand = brandRaw && brandRaw !== '-' ? brandRaw : title.split(/\s+/)[0] || '';
    const offerCount = cpMatch?.[1] ? parseInt(cpMatch[1], 10) : 1;
    const followersCount = fcMatch?.[1] ? parseInt(fcMatch[1], 10) : 0;
    const discountPct = discMatch?.[1] ? parseInt(discMatch[1], 10) : null;
    let hasDetailPage = false;
    if (href) {
      try {
        const link = assertAkakceUrl(resolveAkakceUrl(href));
        const linkId = extractProductIdFromUrl(link.pathname);
        if (linkId && linkId !== productId) continue;
        hasDetailPage = Boolean(linkId);
      } catch { continue; }
    }
    const akakceUrl = hasDetailPage
      ? resolveAkakceUrl(href)
      : `${AKAKCE_BASE}/arama/?q=${encodeURIComponent(title || queryForFallbackUrl)}`;
    const imageUrl = imgMatch?.[1] ? resolveAkakceUrl(imgMatch[1]) : '';

    seenIds.add(productId);
    if (hasDetailPage) {
      PRODUCT_URL_BY_ID.set(productId, {
        title,
        akakceUrl,
        updatedAt: new Date().toISOString(),
      });
    }

    products.push({
      productId,
      title,
      brand,
      lowestPriceTry,
      priceFormatted: formatTry(lowestPriceTry),
      offerCount,
      followersCount,
      discountPct,
      colors,
      hasDetailPage,
      akakceUrl,
      imageUrl,
    });
  }

  return products;
}

interface SinglePageResult {
  searchUrl: string;
  redirectedToCategory: boolean;
  products: AkakceSearchProduct[];
  pager: ParsedPagerInfo;
  fromCache: boolean;
  fetchedAt: string;
}

const PAGE_CACHE = new BoundedCache<string, { expiresAt: number; data: SinglePageResult }>({
  maxEntries: 1000,
  getExpiresAt: byExpiresAt,
});

function buildSearchPageUrl(options: {
  query: string;
  sortBy: AkakceSortBy;
  akakcePage: number;
  page1Meta?: SinglePageResult;
}): string {
  const { query, sortBy, akakcePage, page1Meta } = options;
  if (page1Meta?.redirectedToCategory) {
    const templateBase = page1Meta.pager.nextPageUrl || page1Meta.searchUrl;
    return buildCategoryPageUrl(templateBase, akakcePage, sortBy);
  }
  const sortCode = getAkakceSortCode(sortBy);
  const params = new URLSearchParams({ q: query });
  if (sortCode !== 1) params.set('s', String(sortCode));
  if (akakcePage > 1) params.set('p', String(akakcePage));
  return `${AKAKCE_BASE}/arama/?${params.toString()}`;
}

async function fetchHtmlWithRetry(targetUrl: string): Promise<{ finalUrl: string; html: string }> {
  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    res = await fetchAkakce(targetUrl, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(12000),
    });
    if (res.status === 429 || res.status === 503) {
      const retryAfterSec = Number(res.headers.get('retry-after') ?? '');
      const waitMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(4000, retryAfterSec * 1000)
          : 1200 * (attempt + 1);
      // Without an explicit short delay, pass rate limits back to the caller.
      if (attempt === 2 || retryAfterSec > 4 ||
          (res.status === 429 && !(retryAfterSec > 0)) ||
          (res.headers.has('retry-after') && !Number.isFinite(retryAfterSec))) break;
      await res.body?.cancel();
      await sleep(waitMs);
      continue;
    }
    break;
  }

  if (!res) throw new AkakceError('NETWORK_ERROR', 'Akakçe yanıt vermedi.');
  if (!res.ok) {
    throw upstreamError(res.status);
  }

  const html = await res.text();
  if (
    /Attention Required!|Cloudflare|cf-browser-verification/i.test(html) &&
    !html.includes('id="APL"') &&
    !html.includes('id="CPL"')
  ) {
    throw new AkakceError('UPSTREAM_BLOCKED', 'Akakçe güvenlik doğrulaması tetiklendi.');
  }

  return { finalUrl: res.url || targetUrl, html };
}

async function fetchSingleSearchPage(options: {
  query: string;
  sortBy: AkakceSortBy;
  page: number;
  forceRefresh?: boolean;
  explicitUrl?: string;
  page1Meta?: SinglePageResult;
}): Promise<SinglePageResult> {
  const { query, sortBy, page, forceRefresh, explicitUrl, page1Meta } = options;
  const pageCacheKey = (explicitUrl ?? '') + '|' + `${query.toLocaleLowerCase('tr-TR')}|${sortBy}|p${page}`;

  const cached = PAGE_CACHE.get(pageCacheKey);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, fromCache: true };
  }

  return loadPage(pageCacheKey, async () => {
    let targetUrl = explicitUrl ?? '';
    if (!targetUrl) {
      if (page === 1) {
        targetUrl = buildSearchPageUrl({ query, sortBy, akakcePage: 1 });
      } else {
        const p1 =
          page1Meta ??
          (await fetchSingleSearchPage({ query, sortBy, page: 1, forceRefresh: false }));
        targetUrl = buildSearchPageUrl({ query, sortBy, akakcePage: page, page1Meta: p1 });
      }
    }

    let { finalUrl, html } = await fetchHtmlWithRetry(targetUrl);
    const sortCode = getAkakceSortCode(sortBy);

    // When /arama/?q=...&s=4 redirects to /category.html, Akakçe strips ?s=; re-fetch with ,1,4.html
    if (
      page === 1 &&
      sortCode !== 1 &&
      finalUrl &&
      !finalUrl.includes('/arama/') &&
      !new RegExp(`,${page},${sortCode}\\.html$`, 'i').test(new URL(finalUrl).pathname)
    ) {
      const sortedCategoryUrl = buildCategoryPageUrl(finalUrl, 1, sortBy);
      const sortedRes = await fetchHtmlWithRetry(sortedCategoryUrl);
      finalUrl = sortedRes.finalUrl;
      html = sortedRes.html;
    }

    const products = parseSearchListHtml(html, query);
    if (!products.length && !/ürün bulunamadı|sonuç bulunamadı|aradığınız kriterlere uygun|Aşağıdaki ürünler ilginizi çekebilir/i.test(html)) {
      checkParserOutput('akakce-arama', html, 0, finalUrl);
      throw new AkakceError('PARSE_ERROR', 'Akakçe arama listesi okunamadı.');
    }
    const pager = parsePagerHtml(html, page);
    const data: SinglePageResult = {
      searchUrl: finalUrl,
      redirectedToCategory: Boolean(finalUrl && !finalUrl.includes('/arama/')),
      products,
      pager,
      fromCache: false,
      fetchedAt: new Date().toISOString(),
    };

    PAGE_CACHE.set(pageCacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data,
    });

    return data;
  });
}

const AKAKCE_CANONICAL_PHRASES: Array<[RegExp, string]> = [
  [/(?:^|(?<=\s))kablosuz\s+fare(?:si|ler|leri)?(?=\s|$)/gi, 'kablosuz mouse'],
  [/(?:^|(?<=\s))oyuncu\s+fare(?:si|ler|leri)?(?=\s|$)/gi, 'oyuncu mouse'],
  [/(?:^|(?<=\s))bluetooth\s+fare(?:si)?(?=\s|$)/gi, 'bluetooth mouse'],
  [/(?:^|(?<=\s))diz[üu]st[üu](?:\s+bilgisayar)?(?=\s|$)/gi, 'laptop'],
  [/(?:^|(?<=\s))[çc]ekyat(?:lar|lar[ıi])?(?=\s|$)/gi, 'kanepe'],
  [/(?:^|(?<=\s))ket[ıi]l(?=\s|$)/gi, 'kettle'],
  [/(?:^|(?<=\s))su\s*kaynat[ıi]c[ıi](?:s[ıi])?(?=\s|$)/gi, 'kettle'],
  [/(?:^|(?<=\s))su\s*[ıi]s[ıi]t[ıi]c[ıi]s[ıi]?(?=\s|$)/gi, 'su ısıtıcı'],
  [/(?:^|(?<=\s))su[ıi]s[ıi]t[ıi]c[ıi](?:s[ıi])?(?=\s|$)/gi, 'su ısıtıcı'],
  [/(?:^|(?<=\s))(?:ey[ıi]rfray[ıi]r|airfrayer)(?=\s|$)/gi, 'airfryer'],
  [/(?:^|(?<=\s))s[ıi]cak\s+hava\s+frit[öo]z[üu](?=\s|$)/gi, 'yağsız fritöz'],
  [/(?:^|(?<=\s))(?:ara[çc]|araba)\s+s[üu]p[üu]rge(?:si)?(?=\s|$)/gi, 'oto süpürge'],
  [/makinas[ıi](?=\s|$)/gi, 'makinesi'],
  [/(?:^|(?<=\s))[şs]arzl[ıi](?=\s|$)/gi, 'şarjlı'],
  [/(?:^|(?<=\s))[şs]arz(?=\s|$)/gi, 'şarj'],
  [/(?:^|(?<=\s))(?:blutut|bluetoot)(?=\s|$)/gi, 'bluetooth'],
  [/(?:^|(?<=\s))nofrost(?=\s|$)/gi, 'no frost'],
  [/(?:^|(?<=\s))[çc]aymakinesi(?=\s|$)/gi, 'çay makinesi'],
  [/(?:^|(?<=\s))kahvemakinesi(?=\s|$)/gi, 'kahve makinesi'],
  [/(?:^|(?<=\s))dikeys[üu]p[üu]rge(?=\s|$)/gi, 'dikey süpürge'],
  [/(?:^|(?<=\s))robots[üu]p[üu]rge(?=\s|$)/gi, 'robot süpürge'],
];

const AKAKCE_FILLER_WORDS = new Set([
  'en',
  'ucuz',
  'fiyat',
  'fiyati',
  'fiyatlari',
  'ne',
  'kadar',
  'kac',
  'tl',
  'var',
  'mi',
  'mu',
  'modelleri',
  'modeli',
  'onerisi',
  'tavsiyesi',
  'aktuel',
]);

function prepareAkakceQuery(rawQuery: string): {
  effectiveQuery: string;
  normalizedQuery?: string;
  synonymFallbacks: string[];
  displaySynonyms: string[];
} {
  let cleaned = rawQuery.trim().replace(/\s+/g, ' ')
    .replace(/\b(rx|rtx|gtx)\s*(\d{3,4})\s*(xtx|xt|gre|ti|super)\b/gi, '$1 $2 $3');
  for (const [re, rep] of AKAKCE_CANONICAL_PHRASES) {
    cleaned = cleaned.replace(re, rep);
  }

  // Strip conversational Turkish filler tokens only if meaningful tokens remain
  const words = cleaned.split(/\s+/).filter(Boolean);
  const meaningful = words.filter((w) => !AKAKCE_FILLER_WORDS.has(normalizeTr(w)));
  if (meaningful.length > 0 && meaningful.length < words.length) {
    cleaned = meaningful.join(' ');
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim() || rawQuery.trim();

  const expanded = expandSearchVariants(cleaned);
  const effectiveNorm = normalizeTr(cleaned);
  const rawNorm = normalizeTr(rawQuery);

  return {
    effectiveQuery: cleaned,
    ...(effectiveNorm !== rawNorm ? { normalizedQuery: cleaned } : {}),
    synonymFallbacks: expanded.synonymQueries,
    displaySynonyms: expanded.displaySynonyms,
  };
}

async function resolveCategoryFallbackUrl(query: string): Promise<string | null> {
  try {
    const ac = await autocompleteAkakce(query);
    for (const group of ac.groups) {
      for (const item of group.items) {
        if (
          (item.type === 'c' || item.type === 'bc') &&
          item.akakceUrl &&
          !item.akakceUrl.includes('/arama/') &&
          /\.html$/i.test(item.akakceUrl)
        ) {
          return item.akakceUrl;
        }
      }
    }
    for (const group of ac.groups) {
      for (const item of group.items) {
        if (
          item.akakceUrl &&
          !item.akakceUrl.includes('/arama/') &&
          /\.html$/i.test(item.akakceUrl) &&
          !/,\d+\.html$/i.test(item.akakceUrl)
        ) {
          return item.akakceUrl;
        }
      }
    }
  } catch {
    // Ignore autocomplete fallback errors
  }
  return null;
}

const MAX_AKAKCE_CRAWL_PAGES = 60;
const CHUNK_PAGES_LIMIT = 16;
const PARALLEL_BATCH_SIZE = 3;

export async function searchAkakce(options: {
  query: string;
  sortBy?: AkakceSortBy;
  page?: number;
  limit?: number;
  fetchAll?: boolean;
  startAkakcePage?: number;
  forceRefresh?: boolean;
}): Promise<AkakceSearchResponse> {
  const rawQuery = options.query.trim();
  if (!rawQuery) {
    throw new Error('Arama sorgusu (query) boş olamaz.');
  }

  // Reserve time for detail lookups in compare calls.
  const deadline = Date.now() + 18000;
  const prep = prepareAkakceQuery(rawQuery);
  let query = prep.effectiveQuery;
  const { matches, hasModel } = createProductMatcher(query);
  const appliedSynonyms = new Set<string>(prep.displaySynonyms);

  const sortBy: AkakceSortBy = options.sortBy ?? 'popularity';
  const fetchAll = Boolean(options.fetchAll);
  const startAkPage = fetchAll ? Math.max(1, Math.floor(options.startAkakcePage ?? 1)) : 1;
  const uiPage = fetchAll ? 1 : Math.max(1, Math.floor(options.page ?? 1));
  const limit = fetchAll ? 2500 : Math.min(2500, Math.max(1, Math.floor(options.limit ?? 50)));
  const cacheKey = `${rawQuery.toLocaleLowerCase('tr-TR')}|${sortBy}|all:${fetchAll ? startAkPage : 0}|p${uiPage}|l${limit}`;

  const cached = SEARCH_CACHE.get(cacheKey);
  if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      fromCache: true,
    };
  }

  let page1Meta: SinglePageResult;
  try {
    page1Meta = await fetchSingleSearchPage({
      query,
      sortBy,
      page: 1,
      forceRefresh: options.forceRefresh && startAkPage === 1,
    });
  } catch (primaryErr) {
    if (hasModel || primaryErr instanceof AkakceError) throw primaryErr;
    // Only fall back for ordinary text queries.
    const catUrl = await resolveCategoryFallbackUrl(query);
    if (catUrl) {
      const targetCatUrl = sortBy === 'popularity' ? catUrl : buildCategoryPageUrl(catUrl, 1, sortBy);
      page1Meta = await fetchSingleSearchPage({
        query,
        sortBy,
        page: 1,
        explicitUrl: targetCatUrl,
        forceRefresh: options.forceRefresh && startAkPage === 1,
      });
    } else {
      let recovered: SinglePageResult | null = null;
      for (const syn of prep.synonymFallbacks.slice(0, 2)) {
        await sleep(350);
        try {
          const altRes = await fetchSingleSearchPage({ query: syn, sortBy, page: 1 });
          if (altRes.products.length > 0) {
            recovered = altRes;
            query = syn;
            appliedSynonyms.add(syn);
            break;
          }
        } catch {
          // Continue fallback chain
        }
      }
      if (!recovered) throw primaryErr;
      page1Meta = recovered;
    }
  }

  // If primary search returned 0 products, try autocomplete category URL or synonym fallback
  if (!hasModel && page1Meta.products.length === 0) {
    const catUrl = await resolveCategoryFallbackUrl(query);
    if (catUrl) {
      const targetCatUrl = sortBy === 'popularity' ? catUrl : buildCategoryPageUrl(catUrl, 1, sortBy);
      try {
        const catRes = await fetchSingleSearchPage({
          query,
          sortBy,
          page: 1,
          explicitUrl: targetCatUrl,
        });
        if (catRes.products.length > 0) {
          page1Meta = catRes;
        }
      } catch {
        // Ignore and try synonym fallback
      }
    }
  }

  if (!hasModel && page1Meta.products.length === 0 && prep.synonymFallbacks.length > 0) {
    for (const syn of prep.synonymFallbacks.slice(0, 3)) {
      await sleep(300);
      try {
        const altRes = await fetchSingleSearchPage({ query: syn, sortBy, page: 1 });
        if (altRes.products.length > 0) {
          page1Meta = altRes;
          query = syn;
          appliedSynonyms.add(syn);
          break;
        }
      } catch {
        // Keep trying next synonym
      }
    }
  }

  const entryPage =
    startAkPage === 1
      ? page1Meta
      : await fetchSingleSearchPage({
          query,
          sortBy,
          page: startAkPage,
          forceRefresh: options.forceRefresh,
          page1Meta,
        });

  const startOffset = fetchAll ? 0 : (uiPage - 1) * limit;
  const endOffset = fetchAll ? 2500 : startOffset + limit;

  const initialProducts: AkakceSearchProduct[] =
    entryPage.pager.currentPage === startAkPage ? [...entryPage.products] : [];
  const seenIds = new Set(initialProducts.map((p) => p.productId));
  const matched = initialProducts.filter(p => matches(p.title, p.akakceUrl));
  let knownTotalAkPages = Math.max(page1Meta.pager.totalPages, entryPage.pager.totalPages);
  let lastValidAkPage = initialProducts.length > 0 ? startAkPage : startAkPage - 1;
  let lastValidHasNext = initialProducts.length > 0 && entryPage.pager.hasNextPage;
  let lastNextUrl = entryPage.pager.nextPageUrl;
  let pagesFetched = initialProducts.length > 0 ? 1 : 0;
  let allFromCache = entryPage.fromCache;
  let rateLimited = false;
  let partialSearch = entryPage.pager.currentPage !== startAkPage;

  // A continuation starts a new block even past the regular search limit.
  const estimatedPages = Math.ceil((endOffset + 1) / 32);
  const pageCeiling = fetchAll ? startAkPage + CHUNK_PAGES_LIMIT - 1
    : Math.min(MAX_AKAKCE_CRAWL_PAGES, Math.max(CHUNK_PAGES_LIMIT, estimatedPages));
  let nextBatchStart = startAkPage + 1;
  while (lastValidHasNext && nextBatchStart <= Math.min(pageCeiling, knownTotalAkPages) &&
      (fetchAll || matched.length <= endOffset)) {
    if (Date.now() >= deadline) {
      partialSearch = true;
      break;
    }
    const dynamicLimit = Math.min(pageCeiling, knownTotalAkPages,
      fetchAll ? pageCeiling : Math.max(nextBatchStart, estimatedPages));
    const batchEnd = Math.min(nextBatchStart + PARALLEL_BATCH_SIZE - 1, dynamicLimit);
    if (batchEnd < nextBatchStart) break;

    const pageNums: number[] = [];
    for (let p = nextBatchStart; p <= batchEnd; p += 1) {
      pageNums.push(p);
    }

    const batchResults = await Promise.all(
      pageNums.map(async (akPageNum) => {
        try {
          const data = await fetchSingleSearchPage({
            query,
            sortBy,
            page: akPageNum,
            forceRefresh: options.forceRefresh,
            page1Meta,
          });
          return { ok: true as const, data };
        } catch (err) {
          return { ok: false as const, is429: err instanceof AkakceError && err.status === 429 };
        }
      }),
    );

    let reachedEnd = false;
    for (let i = 0; i < batchResults.length; i += 1) {
      const expectedNum = pageNums[i];
      const itemRes = batchResults[i];
      if (!itemRes.ok) {
        partialSearch = true;
        rateLimited = itemRes.is429;
        lastValidHasNext = true;
        reachedEnd = true;
        break;
      }

      const pageRes = itemRes.data;
      if (pageRes.products.length === 0 || pageRes.pager.currentPage !== expectedNum) {
        partialSearch = true;
        reachedEnd = true;
        lastValidHasNext = false;
        break;
      }

      pagesFetched += 1;
      lastValidAkPage = expectedNum;
      allFromCache = allFromCache && pageRes.fromCache;
      if (pageRes.pager.totalPages > knownTotalAkPages) {
        knownTotalAkPages = pageRes.pager.totalPages;
      }
      lastValidHasNext = pageRes.pager.hasNextPage;
      lastNextUrl = pageRes.pager.nextPageUrl;

      let addedOnPage = 0;
      for (const item of pageRes.products) {
        if (!seenIds.has(item.productId)) {
          seenIds.add(item.productId);
          if (matches(item.title, item.akakceUrl)) matched.push(item);
          addedOnPage += 1;
        }
      }
      if (!addedOnPage) partialSearch = true;
      if (addedOnPage === 0 || !pageRes.pager.hasNextPage) {
        reachedEnd = true;
        lastValidHasNext = false;
        break;
      }
    }

    if (reachedEnd) break;
    nextBatchStart = batchEnd + 1;
    if (!allFromCache && nextBatchStart <= dynamicLimit) {
      await sleep(140);
    }
  }

  const sliced = fetchAll ? matched : matched.slice(startOffset, endOffset);
  partialSearch ||= !fetchAll && lastValidHasNext && lastValidAkPage >= pageCeiling && matched.length <= endOffset;
  const nextAkakcePage = (fetchAll || partialSearch) && lastValidHasNext ? lastValidAkPage + 1 : null;
  const hasMoreAfterSlice = matched.length > endOffset || lastValidHasNext;
  const approxTotalItems = !lastValidHasNext
    ? matched.length
    : Math.max(matched.length, knownTotalAkPages * 32);
  const totalUiPages = fetchAll ? 1 : Math.max(uiPage, Math.ceil(approxTotalItems / limit));

  const fullData: AkakceSearchResponse = {
    warnings: partialSearch ? ['PARTIAL_SEARCH'] : hasModel && !matched.length ? ['MODEL_NOT_FOUND'] : [],
    priceSource: 'search',
    excludedCount: seenIds.size - matched.length,
    query: rawQuery,
    ...(prep.normalizedQuery || query !== rawQuery ? { normalizedQuery: query } : {}),
    ...(appliedSynonyms.size > 0 ? { appliedSynonyms: [...appliedSynonyms] } : {}),
    sortBy,
    page: uiPage,
    limit,
    totalPages: totalUiPages,
    akakceTotalPages: Math.max(lastValidAkPage, knownTotalAkPages),
    hasPrevPage: !fetchAll && uiPage > 1,
    hasNextPage: fetchAll ? Boolean(nextAkakcePage) : hasMoreAfterSlice && sliced.length > 0,
    nextPageUrl: lastNextUrl,
    pagesFetched,
    fetchedAll: fetchAll && !lastValidHasNext && !partialSearch,
    nextAkakcePage,
    rateLimited: rateLimited || undefined,
    searchUrl: page1Meta.searchUrl,
    redirectedToCategory: page1Meta.redirectedToCategory,
    totalParsed: sliced.length,
    fromCache: allFromCache,
    fetchedAt: page1Meta.fetchedAt,
    products: sliced,
  };

  if (!partialSearch) {
    SEARCH_CACHE.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: fullData,
    });
  }

  return fullData;
}

function fetchAutocompleteRaw(q: string) {
  return loadSuggestions(q, () => readSuggestions(q));
}

async function readSuggestions(q: string): Promise<AkakceAutocompleteGroup[]> {
  const url = `${AKAKCE_AC_URL}?q=${encodeURIComponent(q)}`;
  const res = await fetchAkakce(url, {
    headers: {
      ...BROWSER_HEADERS,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    throw upstreamError(res.status);
  }

  const json = (await res.json()) as {
    r?: number;
    result?: {
      groups?: Array<{
        title?: string;
        items?: Array<{
          text?: string;
          action?: { url?: string; type?: string; code?: string | number };
        }>;
      }>;
    };
  };

  if (!Array.isArray(json?.result?.groups) || (json.r !== undefined && json.r !== 0) ||
      json.result.groups.some(g => !g || (g.items !== undefined && !Array.isArray(g.items)))) {
    throw new AkakceError('PARSE_ERROR', 'Otomatik tamamlama yanıtı okunamadı.');
  }
  return json.result.groups.map((g) => ({
    title: g.title ?? 'Sonuçlar',
    items: (g.items ?? [])
      .filter((it) => typeof it?.text === 'string' && typeof it.action?.url === 'string' && it.action.url)
      .map((it) => {
        const akakceUrl = resolveAkakceUrl(it.action?.url ?? '');
        const code = String(it.action?.code ?? extractProductIdFromUrl(akakceUrl));
        if (it.action?.type === 'p' && code && extractProductIdFromUrl(akakceUrl) === code) {
          PRODUCT_URL_BY_ID.set(code, {
            title: it.text ?? '',
            akakceUrl,
            updatedAt: new Date().toISOString(),
          });
        }
        return {
          text: it.text ?? '',
          type: String(it.action?.type ?? 'p'),
          code,
          akakceUrl,
        };
      }),
  }));
}

export async function autocompleteAkakce(query: string): Promise<{
  query: string;
  groups: AkakceAutocompleteGroup[];
}> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { query: '', groups: [] };
  }

  let groups = await fetchAutocompleteRaw(trimmed);
  const totalItems = groups.reduce((acc, g) => acc + g.items.length, 0);
  if (totalItems === 0) {
    const prep = prepareAkakceQuery(trimmed);
    const candidates = [prep.effectiveQuery, ...prep.synonymFallbacks.slice(0, 2)].filter(
      (c, i, arr) => c && c !== trimmed && arr.indexOf(c) === i,
    );
    for (const alt of candidates) {
      groups = await fetchAutocompleteRaw(alt);
      if (groups.some((g) => g.items.length > 0)) {
        break;
      }
    }
  }

  return { query: trimmed, groups };
}

function resolveProductTargetUrl(productUrlOrId: string): string {
  const trimmed = productUrlOrId.trim();
  if (!trimmed) {
    throw new AkakceError('INVALID_ARGUMENT', 'Akakçe ürün URL adresi veya ürün ID (productId) gerekli.');
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    const url = assertAkakceUrl(trimmed.startsWith('/') ? resolveAkakceUrl(trimmed) : trimmed.replace(/^http:\/\//i, 'https://'));
    if (!extractProductIdFromUrl(url.pathname) || url.hostname === 'api6.akakce.com') {
      throw new AkakceError('INVALID_ARGUMENT', 'Akakçe ürün bağlantısı gerekli.');
    }
    url.hash = '';
    return url.toString();
  }
  if (!/^[1-9]\d{0,15}$/.test(trimmed)) {
    throw new AkakceError('INVALID_ARGUMENT', 'Akakçe ürün bağlantısı veya sayısal ürün kimliği gerekli.');
  }
  const cached = PRODUCT_URL_BY_ID.get(trimmed);
  if (cached?.akakceUrl) {
    return cached.akakceUrl;
  }
  return `${AKAKCE_BASE}/urun/en-ucuz-x-fiyati,${trimmed}.html`;
}

export async function getAkakceProductDetails(
  productUrlOrId: string,
  options: { forceRefresh?: boolean } = {},
): Promise<AkakceProductDetails> {
  const targetUrl = resolveProductTargetUrl(productUrlOrId);
  const cached = DETAIL_CACHE.get(targetUrl);
  if (!options.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, fromCache: true };
  }

  return loadProduct(targetUrl, () => readProduct(targetUrl));
}

async function readProduct(targetUrl: string): Promise<AkakceProductDetails> {
  const res = await fetchAkakce(targetUrl, {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(14000),
  });

  if (!res.ok) {
    throw upstreamError(res.status);
  }

  const html = await res.text();
  const finalUrl = res.url || targetUrl;
  const requestedId = extractProductIdFromUrl(new URL(targetUrl).pathname);
  const productId = extractProductIdFromUrl(new URL(finalUrl).pathname);
  if (requestedId && productId !== requestedId) {
    throw new AkakceError('PRODUCT_MISMATCH', 'Başka bir ürüne yönlendirildi.');
  }
  if (!productId) throw new AkakceError('INVALID_ARGUMENT', 'Akakçe ürün bağlantısı gerekli.');
  if (/cf-browser-verification|<title>Just a moment|<title>Attention Required/i.test(html)) {
    throw new AkakceError('UPSTREAM_BLOCKED', 'Akakçe doğrulama istiyor.');
  }

  // 1. Parse <ul id="PL"> live seller offers
  const plMatch = html.match(/<ul[^>]*id=["']PL["'][^>]*>([\s\S]*?)<\/ul>/i);
  const fallback: AkakceSellerOffer[] = [];
  if (plMatch?.[1]) {
    const liChunks = plMatch[1].split(/<li\b/i).slice(1);
    liChunks.forEach((rawLi) => {
      const li = rawLi.split('</li>')[0] ?? rawLi;
      const ptMatch = li.match(/<span[^>]*class=["'](?:[^"']*\s)?pt_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i);
      const priceTry = parseTurkishTry(decodeHtml(ptMatch?.[1] ?? ''));
      if (priceTry <= 0) return;

      const badgeText = decodeHtml(
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?bdgv_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '',
      );
      const shippingInfo =
        decodeHtml(
          li.match(/<em[^>]*class=["'](?:[^"']*\s)?uk_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/em>/i)?.[1] ?? '',
        ) || 'Kargo bilgisi satıcıda';
      const sellerTitle = decodeHtml(
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?pn_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '',
      );
      const campaignNote = decodeHtml(
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?vds_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '',
      );
      const stockText = decodeHtml(
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?stock_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '',
      );
      if (/\b(?:stok(?:ta)? yok|tukendi|0 adet|stok disi)\b/.test(normalizeTr(stockText))) return;
      const shippingEta = decodeHtml(
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?sd_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '',
      );
      const updatedAgo = decodeHtml(
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?bd_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '',
      ).replace(/^Son güncelleme:\s*/i, '');

      const vSpan =
        li.match(/<span[^>]*class=["'](?:[^"']*\s)?v_v8(?:\s[^"']*)?["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '';
      const imgAlt = decodeHtml(vSpan.match(/<img[^>]+alt=["']([^"']+)["']/i)?.[1] ?? '');
      const vText = decodeHtml(vSpan.split(/<span\b/i)[0]).replace(/^\/+/, '').trim();
      const marketplace = imgAlt || vText.split('/')[0] || 'Mağaza';

      const fee = shippingInfo.match(/(?:[-−]?\s*[\d.]+(?:,\d{1,2})?)\s*(?:TL|₺)/i)?.[0];
      const shippingTry = /ücretsiz/i.test(shippingInfo) ? 0 : fee ? parseTurkishTry(fee) || undefined : undefined;
      fallback.push({
        shippingTry,
        totalTry: shippingTry === undefined ? undefined : Math.round((priceTry + shippingTry) * 100) / 100,
        rank: fallback.length + 1,
        isCheapest: fallback.length === 0 || /en ucuz/i.test(badgeText),
        marketplace,
        sellerName: vText || marketplace,
        sellerTitle: sellerTitle || decodeHtml(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? ''),
        priceTry,
        priceFormatted: formatTry(priceTry),
        shippingInfo,
        isFreeShipping: /ücretsiz/i.test(shippingInfo),
        campaignNote,
        stockText,
        shippingEta,
        updatedAgo,
      });
    });
  }

  const coverage = await collectOffers(html, productId, fallback, async url => {
    const response = await fetchAkakce(url, {
      headers: { ...BROWSER_HEADERS, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw upstreamError(response.status);
    return response.json();
  });
  const { offers } = coverage;

  // 2. Parse <table class="graph_table"> real price history
  const priceHistory: AkakcePriceHistoryRow[] = [];
  const tableMatch = html.match(/<table[^>]*class=["'][^"']*graph_table[^"']*["'][^>]*>([\s\S]*?)<\/table>/i);
  if (tableMatch?.[1]) {
    for (const trMatch of tableMatch[1].matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
      const tds = Array.from(trMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi));
      if (tds.length < 4) continue;
      const date = decodeHtml(tds[0][1]);
      const lowestPriceTry = parseTurkishTry(decodeHtml(tds[1][1]));
      const changeTry = parseTurkishTry(decodeHtml(tds[2][1]).replace(/[-−]/g, ''));
      const pctRaw = decodeHtml(tds[3][1]).replace('%', '').replace(',', '.');
      const changePct = parseFloat(pctRaw);
      const isDown = tds[2][1].includes('green') || tds[3][1].includes('green');
      const isUp = tds[2][1].includes('red') || tds[3][1].includes('red');
      if (date && lowestPriceTry > 0) {
        priceHistory.push({
          date,
          lowestPriceTry,
          changeTry,
          changePct: Number.isFinite(changePct) ? changePct : 0,
          direction: isDown ? 'down' : isUp ? 'up' : 'flat',
        });
      }
    }
  }

  // 3. Parse JSON-LD ProductGroup metadata (specs, variants, rating, direct offer URLs)
  let title = decodeHtml(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '');
  let category = '';
  let description = '';
  let imageUrl = '';
  let ratingValue: number | null = null;
  let ratingCount: number | null = null;
  const specs: AkakceProductSpec[] = [];
  const variants: AkakceProductVariant[] = [];
  const similarProducts: Array<{ name: string; akakceUrl: string }> = [];

  for (const ldMatch of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const ld = JSON.parse(ldMatch[1].trim()) as Record<string, unknown>;
      if (!title && typeof ld.name === 'string') title = ld.name;
      if (typeof ld.category === 'string') category = ld.category;
      if (typeof ld.description === 'string') description = ld.description;
      if (typeof ld.image === 'string') imageUrl = ld.image;
      else if (Array.isArray(ld.image) && typeof ld.image[0] === 'string') imageUrl = ld.image[0];

      if (ld.aggregateRating && typeof ld.aggregateRating === 'object') {
        const ar = ld.aggregateRating as { ratingValue?: string | number; ratingCount?: string | number };
        const rv = Number(ar.ratingValue);
        const rc = Number(ar.ratingCount);
        if (Number.isFinite(rv)) ratingValue = rv;
        if (Number.isFinite(rc)) ratingCount = rc;
      }

      if (Array.isArray(ld.additionalProperty)) {
        for (const prop of ld.additionalProperty) {
          if (prop && typeof prop === 'object') {
            const p = prop as { name?: string; value?: string | number };
            if (p.name && p.value !== undefined) {
              specs.push({ name: String(p.name), value: String(p.value) });
            }
          }
        }
      }

      if (Array.isArray(ld.hasVariant)) {
        for (const v of ld.hasVariant) {
          if (!v || typeof v !== 'object') continue;
          const vr = v as {
            name?: string;
            sku?: string;
            color?: string;
            url?: string;
            offers?: Array<{ price?: string | number; availability?: string; url?: string; seller?: { name?: string } }>;
          };
          const vOffers = Array.isArray(vr.offers) ? vr.offers : [];
          const firstOffer = vOffers[0];
          const pVal = firstOffer?.price ? Number(firstOffer.price) : null;
          variants.push({
            name: vr.name ?? '',
            sku: vr.sku ?? '',
            color: vr.color ?? '',
            akakceUrl: vr.url ? resolveAkakceUrl(vr.url) : '',
            priceTry: pVal && pVal > 0 ? pVal : null,
            inStock: firstOffer?.availability ? /(?:^|\/)InStock$/i.test(firstOffer.availability) : null,
          });

          // Match direct offer URLs from JSON-LD back into PL offers when available
          if (String(vr.sku ?? '') === productId || vr.url === finalUrl) {
            for (const jOffer of vOffers) {
              if (!jOffer.url || !jOffer.price) continue;
              const jPrice = Number(jOffer.price);
              const seller = jOffer.seller?.name;
              if (!seller || !/^https:\/\//i.test(jOffer.url)) continue;
              const matches = offers.filter(o => o.priceTry === jPrice &&
                normalizeTr(o.sellerName) === normalizeTr(seller));
              if (matches.length === 1) matches[0].directUrl = jOffer.url;
            }
          }
        }
      }

      if (Array.isArray(ld.isSimilarTo)) {
        for (const sim of ld.isSimilarTo.slice(0, 8)) {
          if (sim && typeof sim === 'object') {
            const s = sim as { name?: string; url?: string };
            if (s.name && s.url) {
              similarProducts.push({ name: s.name, akakceUrl: resolveAkakceUrl(s.url) });
            }
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  if (!imageUrl) {
    const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
    if (ogImg) imageUrl = resolveAkakceUrl(ogImg);
  }

  // Seller titles can be bundled systems even under a standalone component page.
  const matcher = createProductMatcher(title);
  const relevant = offers.filter(o => matcher.matches(o.sellerTitle, '', true));
  if (relevant.length !== offers.length) {
    coverage.excludedOfferCount = offers.length - relevant.length;
    coverage.offers = relevant;
    relevant.forEach((o, i) => { o.rank = i + 1; o.isCheapest = i === 0; });
    coverage.warnings = coverage.warnings.filter(w => w !== 'PRICE_MISMATCH');
    if (relevant.length && coverage.lowestMarketPriceTry !== null &&
        relevant.every(o => o.priceTry > coverage.lowestMarketPriceTry!)) coverage.warnings.push('PRICE_MISMATCH');
    if (!relevant.length) coverage.warnings.push(coverage.marketPrices.length ? 'MARKET_PRICE_ONLY' : 'NO_OFFERS');
  }
  const prices = relevant.map((o) => o.priceTry).filter((p) => p > 0);
  const lowestPriceTry = prices.length > 0 ? Math.min(...prices) : null;
  const highestListedPriceTry = prices.length > 0 ? Math.max(...prices) : null;

  if (productId && title) {
    PRODUCT_URL_BY_ID.set(productId, {
      title,
      akakceUrl: finalUrl,
      updatedAt: new Date().toISOString(),
    });
  }

  const details: AkakceProductDetails = {
    productId,
    title: title || `Akakçe #${productId}`,
    category,
    description,
    akakceUrl: finalUrl,
    imageUrl,
    lowestPriceTry,
    highestListedPriceTry,
    offerCount: relevant.length,
    ratingValue,
    ratingCount,
    fromCache: false,
    fetchedAt: new Date().toISOString(),
    ...coverage,
    priceHistory,
    specs,
    variants,
    similarProducts,
  };

  if (!coverage.expansionError) {
    const entry = { expiresAt: Date.now() + CACHE_TTL_MS, data: details };
    DETAIL_CACHE.set(finalUrl, entry);
  }

  return details;
}

export function getAkakceCacheSummary() {
  return {
    cachedSearches: SEARCH_CACHE.size,
    cachedProductDetails: DETAIL_CACHE.size,
    knownProductIds: Array.from(PRODUCT_URL_BY_ID.entries())
      .slice(-25)
      .reverse()
      .map(([productId, info]) => ({
        productId,
        ...info,
      })),
  };
}
