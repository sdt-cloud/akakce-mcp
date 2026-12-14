import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { executeMcpTool, listMcpTools } from '../src/mcp/tools.ts';

const market = '<ul class="pp_v8" id="MP_h111"><li><span class="iC pt_v8 notRedirect"><b><img alt="Vatan Bilgisayar"/></b>8.699 <i>TL</i></span></li></ul>';
const offer = '<ul id="PL"><li><span class="pt_v8">14.000<i>,00 TL</i></span><span class="v_v8"><img alt="MediaMarkt"/><span class="rc_v8"><span>8,6</span></span></span></li></ul>';
const title = '<h1>Test</h1>';
const more = '<button id="SAP">Daha fazla fiyat gör</button>';
function searchRow(id: number, name: string) {
  return '<li data-pr="' + id + '" data-cp="22"><a href="/x/fiyati,' + id +
    '.html"><h3 class="pn_v8">' + name + '</h3></a><span class="pt_v9">8.699<i>,00 TL</i></span></li>';
}
function pg(n: number) {
  return {
    pgCode: n, vdCode: 44, vdName: 'Hepsiburada', pgName: 'Test ürünü',
    price: 14000 + n, pgNick: n === 21 ? 'VATAN BİLGİSAYAR' : 'Satıcı ' + n, shipPrice: 0,
  };
}
function expanded(prCode: number, rows: unknown[], count = 22) {
  return Response.json({ r: 0, result: { components: [
    { type: 'filter', data: [{ info: { prCode, totalPgCount: count }, vendors: [{ vdCode: 44, count }] }] },
    { type: 'pgList', data: rows },
  ] } });
}
function mockHttp(t: TestContext, handle: (url: URL) => Response) {
  return t.mock.method(globalThis, 'fetch', async (url: URL) => handle(url));
}
async function detail(id: number, extra = {}) {
  const res = await executeMcpTool('akakce_get_product_offers', { productUrlOrId: String(id), forceRefresh: true, ...extra });
  assert.deepEqual(JSON.parse(res.content[0].text), JSON.parse(JSON.stringify(res.structuredContent)));
  return res.structuredContent;
}

test('hatalı parametre, bilinmeyen araç ve istek sınırı ayrılır', async t => {
  mockHttp(t, () => new Response('', { status: 429 }));
  assert.equal((await detail(90)).error_code, 'RATE_LIMITED');
  assert.equal((await detail(90, { productUrlOrId: 'https://example.org/x' })).error_code, 'INVALID_ARGUMENT');
  assert.equal((await executeMcpTool('akakce_search')).structuredContent.error_code, 'INVALID_ARGUMENT');
  assert.equal((await executeMcpTool('missing')).structuredContent.error_code, 'UNKNOWN_TOOL');
});

test('piyasa fiyatı, teklif, satıcı puanı ve stok ayrılır', async t => {
  mockHttp(t, () => new Response(title + market + offer));
  const d = await detail(91);
  assert.equal(d.lowestPriceTry, 14000);
  assert.equal(d.lowestMarketPriceTry, 8699);
  assert.deepEqual(d.marketPrices, [{ store: 'Vatan Bilgisayar', priceTry: 8699, redirectable: false, stock: 'unknown' }]);
  assert.deepEqual(d.warnings, ['PRICE_MISMATCH']);
  assert.equal((d.offers as {sellerName: string}[])[0].sellerName, 'MediaMarkt');
});

test('bileşenlerdeki fiyat kuruşları ve satıcı adı korunur', async t => {
  const tag = (name: string, props: object) => '<astro-island component-url="/' + name +
    '.js" props="' + JSON.stringify(props).replace(/"/g, '&quot;') + '"></astro-island>';
  const encode = (item: object) => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, [0, v]]));
  const content = tag('MarketPrices', { data: [1, [[0, encode({ vdName: 'İtopya', price: 999.85, isNotRedirectable: true })]]] }) +
    tag('PgViewContent', { metadata: [0, encode({ code: 92, countOfPrCode: 1 })],
      initialPgList: [1, [[0, encode({ ...pg(21), shipPrice: 59.90 })]]] });
  mockHttp(t, () => new Response(title + content));
  const d = await detail(92);
  assert.equal(d.lowestMarketPriceTry, 999.85);
  assert.equal((d.offers as {totalTry: number}[])[0].totalTry, 14080.9);
  assert.equal((d.offers as {sellerName: string}[])[0].sellerName, 'VATAN BİLGİSAYAR');
});

test('satıcı filtresi, tekilleştirme ve sayfalama ilk 16 sonrasında da çalışır', async t => {
  const calls = mockHttp(t, url => {
    if (url.hostname === 'www.akakce.com') return new Response(title + offer + market + more);
    assert.equal(url.pathname, '/product/pgList');
    assert.equal(url.searchParams.get('prCode'), '93');
    const n = url.searchParams.get('vendorCodes') === '44' ? 22 : 4;
    return expanded(93, Array.from({ length: n }, (_, i) => pg(i + 1)));
  });
  const d = await detail(93, { limit: 5 });
  assert.equal(calls.mock.callCount(), 3);
  assert.equal(d.offerCount, 22);
  assert.equal(d.nextOffset, 5);
  assert.equal((d.offers as unknown[]).length, 5);
  const page = await detail(93, { offset: 20, forceRefresh: false });
  assert.equal(page.nextOffset, null);
  assert.equal((page.offers as unknown[]).length, 2);
  const v = await detail(93, { seller: 'vatan', forceRefresh: false });
  assert.equal(v.offerCount, 1);
  assert.equal(v.lowestPriceTry, 14021);
  assert.equal(v.lowestMarketPriceTry, 8699);
  assert.equal(calls.mock.callCount(), 3);
});

test('karşılaştırmada ilk beş dışındaki satıcı ve arama farkı görünür', async t => {
  mockHttp(t, url => {
    if (url.pathname === '/arama/') return new Response('<ul id="APL">' + searchRow(94, 'AOC Q27G4XF') + '</ul>');
    if (url.hostname === 'www.akakce.com') return new Response(title + offer + more);
    return expanded(94, Array.from({ length: 22 }, (_, i) => pg(i + 1)));
  });
  const res = await executeMcpTool('akakce_compare_product_prices', { query: 'AOC Q27G4XF', offerLimit: 5 });
  const item = (res.structuredContent.items as {topOffers: unknown[], sellers: string[], warnings: string[],
    lowestPriceTry: number, searchLowestPriceTry: number}[])[0];
  assert.equal(item.topOffers.length, 5);
  assert.ok(item.sellers.includes('Hepsiburada/VATAN BİLGİSAYAR'));
  assert.ok(item.warnings.includes('PRICE_MISMATCH'));
  assert.equal(item.searchLowestPriceTry, 8699);
  assert.equal(item.lowestPriceTry, 14001);
});

test('bozuk, kısıtlı veya başka ürüne ait devam yanıtı ilk teklifleri silmez', async t => {
  const replies = [new Response('oops'), new Response('', { status: 429 }), expanded(95, [pg(2)])];
  mockHttp(t, url => url.hostname === 'www.akakce.com' ? new Response(title + offer + more) : replies.shift()!);
  for (const code of ['PARSE_ERROR', 'RATE_LIMITED', 'PRODUCT_MISMATCH']) {
    const d = await detail(96, { forceRefresh: false });
    assert.equal(d.offerCount, 1);
    assert.equal(d.expansionError, code);
    assert.deepEqual(d.warnings, ['OFFER_EXPANSION_FAILED', 'PARTIAL_OFFERS']);
  }
});

test('kaynağın toplam sayısı alınan kayıt sayısından ayrılır', async t => {
  mockHttp(t, url => url.hostname === 'www.akakce.com' ? new Response(title + more) : expanded(97, [pg(1), pg(1), pg(2)]));
  const d = await detail(97);
  assert.equal(d.offerCount, 2);
  assert.equal(d.reportedOfferCount, 22);
  assert.deepEqual(d.warnings, ['PARTIAL_OFFERS']);
});

test('teklif yok, yalnız piyasa fiyatı var ve bozuk sayfa ayrılır', async t => {
  const replies = [title + '<b>Fiyat bulunamadı </b>', title + market, '<html></html>'];
  mockHttp(t, () => new Response(replies.shift()));
  const empty = await detail(98);
  assert.equal(empty.lowestPriceTry, null);
  assert.deepEqual(empty.warnings, ['NO_OFFERS']);
  const only = await detail(98);
  assert.equal(only.lowestPriceTry, null);
  assert.deepEqual(only.warnings, ['MARKET_PRICE_ONLY']);
  assert.equal((await detail(98)).error_code, 'PARSE_ERROR');
});

test('sonuç bulunamadı önerileri ve farklı model kodları eşleşme sayılmaz', async t => {
  const wrong = searchRow(10, 'Asus RX 9070 XT');
  const correct = searchRow(11, 'XFX RX-96TSW16BQ 16 GB');
  const pages = ['<p>için herhangi bir ürün bulunamadı.</p>' + wrong, wrong, wrong + correct];
  mockHttp(t, () => new Response(pages.shift()));
  for (const n of [0, 0, 1]) {
    const result = await executeMcpTool('akakce_search', { query: 'RX-96TSW16BQ', forceRefresh: true });
    assert.equal(result.structuredContent.totalParsed, n);
    assert.deepEqual(result.structuredContent.warnings, n ? [] : ['MODEL_NOT_FOUND']);
  }
});

test('mağaza ve devam alanları MCP araç tanımında yayınlanır', () => {
  const prop = (name: string) => listMcpTools().find(t => t.name === name)!.inputSchema.properties;
  assert.ok(prop('akakce_get_product_offers').offset);
  assert.ok(prop('akakce_compare_product_prices').offerLimit);
  assert.ok(prop('akakce_compare_product_prices').seller);
});

test('boş piyasa dizisi geçerlidir, bozuk bileşen uyarı verir', async t => {
  const states = ['{&quot;data&quot;:[1,[]]}', 'not-json'];
  mockHttp(t, () => new Response(title + offer + '<astro-island component-url="/MarketPrices.js" props="' +
    states.shift() + '"></astro-island>'));
  assert.deepEqual((await detail(99)).warnings, []);
  assert.deepEqual((await detail(99)).warnings, ['MARKET_PARSE_ERROR']);
});

test('monitör sorgusunda ekran koruyucular ancak açıkça istendiğinde gelir', async t => {
  mockHttp(t, () => new Response('<ul id="APL">' + searchRow(120, 'AOC Q27G4XF ekran koruyucu') +
    searchRow(121, 'AOC Q27G4XF monitör') + '</ul>'));
  const res = await executeMcpTool('akakce_search', { query: 'AOC Q27G4XF', forceRefresh: true });
  assert.equal(res.structuredContent.totalParsed, 1);
  const explicit = await executeMcpTool('akakce_search', { query: 'AOC Q27G4XF ekran koruyucu', forceRefresh: true });
  assert.ok((explicit.structuredContent.products as {productId: string}[]).some(p => p.productId === '120'));
});

test('piyasa fiyatıyla eşleşen mağaza için farklı satıcının teklifi kullanılmaz', async t => {
  mockHttp(t, () => new Response(title + market + offer));
  const result = await detail(101, { seller: 'vatan' });
  assert.equal(result.lowestPriceTry, null);
  assert.equal(result.lowestMarketPriceTry, 8699);
  assert.deepEqual(result.warnings, ['MARKET_PRICE_ONLY']);
});

test('yönlendirme ile değişen ürün kimliği kabul edilmez', async t => {
  mockHttp(t, url => url.pathname.includes('102.html')
    ? new Response(null, { status: 302, headers: { location: '/x/y,103.html' } })
    : new Response(title + offer));
  assert.equal((await detail(102)).error_code, 'PRODUCT_MISMATCH');
});

test('kaynak toplamından daha çok farklı teklif de uyarı üretir', async t => {
  mockHttp(t, url => url.hostname === 'www.akakce.com' ? new Response(title + more) : expanded(104, [pg(1), pg(2)], 1));
  const d = await detail(104);
  assert.equal(d.offerCount, 2);
  assert.deepEqual(d.warnings, ['OFFER_COUNT_MISMATCH']);
});
