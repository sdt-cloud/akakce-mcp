import assert from 'node:assert/strict';
import { test } from 'node:test';
import { executeMcpTool } from '../src/mcp/tools.ts';

const detail = (id: string, args = {}) => executeMcpTool('akakce_get_product_offers', { productUrlOrId: id, ...args });
const search = (query: string, args = {}) => executeMcpTool('akakce_search', { query, ...args });
const offer = (name: string, price: string, stock = '', shipping = '') =>
  '<li><span class="v_v8">' + name + '</span><span class="pt_v8">' + price +
  ' TL</span><span class="stock_v8">' + stock + '</span><em class="uk_v8">' + shipping + '</em></li>';
const product = (rows: string) => '<h1>Deneme</h1><ul id="PL">' + rows + '</ul>';
const hit = (n: number, title = 'Deneme') => '<li data-pr="' + n + '"><a href="/x/test,' + n +
  '.html"><h3 class="pn_v8">' + title + '</h3></a><span class="pt_v9">4.299<i>,50 TL</i></span>16 fiyat</li>';
const page = (items: string, last = 1) => '<ul id="APL">' + items +
  '</ul><p class="pager_v9"><a title="Sayfa ' + last + '"></a></p>';

for (const [status, code] of [[403, 'UPSTREAM_BLOCKED'], [404, 'PRODUCT_NOT_FOUND'],
  [429, 'RATE_LIMITED'], [500, 'UPSTREAM_HTTP_ERROR'], [503, 'UPSTREAM_HTTP_ERROR']] as const) {
  test('HTTP ' + status + ' kodu ve kaynak durumu kaybolmaz', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status }));
    const r = await detail(String(9000 + status));
    assert.equal(r.isError, true);
    assert.equal(r.structuredContent.error_code, code);
    assert.equal(r.structuredContent.httpStatus, status);
    assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent);
  });
}
for (const [error, code] of [
  [new DOMException('', 'TimeoutError'), 'UPSTREAM_TIMEOUT'],
  [new DOMException('', 'AbortError'), 'UPSTREAM_TIMEOUT'],
  [new TypeError('fetch failed'), 'NETWORK_ERROR'],
  [new SyntaxError('invalid JSON'), 'PARSE_ERROR'],
  [new Error('unexpected'), 'INTERNAL_ERROR'],
] as const) {
  test('Bağlantı veya ayrıştırma hatası sonrası toparlanma – ' + error.name, async t => {
    let count = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      if (!count++) throw error;
      return new Response(product(offer('Tek', '100')));
    });
    const id = '80' + error.name.length;
    const replies = await Promise.all(Array.from({ length: 30 }, () => detail(id, { forceRefresh: true })));
    for (const r of replies) assert.equal(r.structuredContent.error_code, code);
    assert.equal(count, 1);
    assert.equal((await detail(id, { forceRefresh: true })).structuredContent.offerCount, 1);
    assert.equal(count, 2);
  });
}

test('Geçersiz araç parametreleri önbelleğe veya ağa ulaşmaz', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  for (const id of ['0', '123x', 'ftp://akakce.com/x', 'https://www.akakce.com/arama/?q=x', '/urun/xxx',
    'https://www.akakce.com/x,124.html/yanlis', 'https://api6.akakce.com/x,5.html']) {
    assert.equal((await detail(id)).structuredContent.error_code, 'INVALID_ARGUMENT', id);
  }
  for (const arg of [{ seller: '---' }, { offset: null }, { limit: false }, { limit: ' ' }, { limit: '2.3' },
    { limit: [] }, { forceRefresh: 'no' }, { seller: {} }]) {
    assert.equal((await detail('874', arg)).structuredContent.error_code, 'INVALID_ARGUMENT');
  }
  assert.equal(mock.mock.callCount(), 0);
});

test('Ürün HTML stok, kargo, kuruş, hatalı fiyat ve sıralama', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(product(
    offer('A', '1.000,75', 'Stokta 10 adet', '59,95 TL kargo') + offer('B', '1.030,50', '', 'Ücretsiz kargo') +
    offer('C', '1', 'Stokta yok') + offer('D', '10', 'Tükendi') + offer('E', '-100') +
    offer('F', '0') + offer('G', '8,8,8') + offer('H', '100', '0 adet'))));
  const d = (await detail('5001')).structuredContent;
  assert.equal(d.offerCount, 2);
  assert.equal(d.lowestPriceTry, 1000.75);
  const offers = d.offers as { sellerName: string; totalTry: number }[];
  assert.deepEqual(offers.map(x => [x.sellerName, x.totalTry]), [['B', 1030.5], ['A', 1060.7]]);
});
test('Stokta kalmayan ürün için ayrıştırma hatası üretilmez', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(product(offer('A', '100', 'Tükendi'))));
  const d = (await detail('5002')).structuredContent;
  assert.equal(d.lowestPriceTry, null);
  assert.deepEqual(d.warnings, ['NO_OFFERS']);
});
test('Sıfır ve negatif stoklu JSON satırları fiyat olamaz', async t => {
  t.mock.method(globalThis, 'fetch', async (url: URL) => url.hostname !== 'api6.akakce.com'
    ? new Response('<h1>Deneme</h1><button id="SAP"></button>')
    : Response.json({ r: 0, result: { components: [
      { type: 'filter', data: [{ info: { prCode: 5003, totalPgCount: 2 } }] },
      { type: 'pgList', data: [0, -1].map((stock, i) => ({
        stock, pgCode: i + 1, vdCode: 1, pgName: 'Deneme', vdName: 'A', price: 1,
      })) },
    ] } }));
  const d = (await detail('5003')).structuredContent;
  assert.equal(d.offerCount, 0);
  assert.equal(d.cheapestOffer, null);
  assert.deepEqual(d.warnings, ['PARTIAL_OFFERS', 'NO_OFFERS']);
});
test('Geçmiş boşken güncel tutar geçmişe eklenmez', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(product(offer('A', '300'))));
  const d = (await executeMcpTool('akakce_get_price_history', { productUrlOrId: '5004' })).structuredContent;
  assert.equal(d.currentLowestTry, 300);
  assert.equal(d.minRecordedTry, null);
  assert.equal(d.maxRecordedTry, null);
  assert.equal(d.historyCount, 0);
});
test('Geçmişte fiyat değişim yönü, tarih, kuruş ve uç değerler', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(product(offer('A', '300')) +
    '<table class="graph_table"><tr><td>10.01.2026</td><td>250,50 TL</td><td><i class="green">-49,50</i></td><td>%16,5</td></tr>' +
    '<tr><td>09.01.2026</td><td>300 TL</td><td><i class="red">50</i></td><td>%20</td></tr></table>'));
  const d = (await executeMcpTool('akakce_get_price_history', { productUrlOrId: '5005' })).structuredContent;
  assert.equal(d.minRecordedTry, 250.5);
  assert.equal(d.maxRecordedTry, 300);
  assert.deepEqual(d.priceHistory, [
    { date: '10.01.2026', lowestPriceTry: 250.5, changeTry: 49.5, changePct: 16.5, direction: 'down' },
    { date: '09.01.2026', lowestPriceTry: 300, changeTry: 50, changePct: 20, direction: 'up' },
  ]);
});
test('1.000 eşzamanlı fiyat sorgusu, 10 ürün ve ayrı mağaza filtreleri', async t => {
  const load = t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const id = Number(url.pathname.match(/,(\d+)\.html/)?.[1]);
    await new Promise(resolve => setTimeout(resolve, id % 5));
    return new Response(product(offer('Diğer', String(id)) + offer('Vatan Bilgisayar', String(id + 1))));
  });
  const batch = await Promise.all(Array.from({ length: 1000 }, (_, i) =>
    detail(String(6100 + i % 10), Math.floor(i / 10) % 2 ? { seller: 'VATAN' } : {})));
  assert.equal(load.mock.callCount(), 10);
  for (const [i, r] of batch.entries()) {
    const single = Math.floor(i / 10) % 2;
    assert.equal(r.structuredContent.offerCount, 2 - single);
    const first = r.structuredContent.cheapestOffer as { isCheapest: boolean; rank: number; priceTry: number };
    assert.equal(first.rank, 1);
    assert.ok(first.isCheapest);
    assert.equal(first.priceTry, 6100 + i % 10 + single);
  }
  assert.equal((await detail('6100')).structuredContent.fromCache, true);
  assert.equal((await detail('6100', { forceRefresh: true })).structuredContent.fromCache, false);
  assert.equal(load.mock.callCount(), 11);
});
test('Arama ve otomatik tamamlama için eşzamanlı çağrılar tekilleşir', async t => {
  const load = t.mock.method(globalThis, 'fetch', async (url: URL) => url.pathname === '/autocomplete'
    ? Response.json({ r: 0, result: { groups: [{ title: 'Ürün', items: [{ text: 'ABC', action: { url: '/x' } }] }] } })
    : new Response(page(hit(6161))));
  const batch = await Promise.all(Array.from({ length: 500 }, (_, i) => i % 2 ?
    search('Deneme', { limit: i % 6 + 1 }) : executeMcpTool('akakce_autocomplete', { query: 'ABC' })));
  assert.equal(load.mock.callCount(), 2);
  assert.ok(batch.every(r => !r.isError));
});
test('Süresi dolmuş önbellek yenilenir', async t => {
  let time = Date.now();
  t.mock.method(Date, 'now', () => time);
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response(product(offer('A', String(++n)))));
  for (const [elapsed, price] of [[0, 1], [299999, 1], [2, 2]]) {
    time += elapsed;
    assert.equal((await detail('6200')).structuredContent.lowestPriceTry, price);
  }
});

test('Yanlış ürün kimliğine giden bağlantı listelenmez, fiyat metni sonraki sayıyla birleşmez', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(page(
    hit(6301).replace('test,6301', 'test,6302') + hit(6303) + hit(6303))));
  const d = (await search('doğrulama')).structuredContent;
  assert.equal(d.totalParsed, 1);
  const [first] = d.products as { productId: string; lowestPriceTry: number }[];
  assert.equal(first.productId, '6303');
  assert.equal(first.lowestPriceTry, 4299.5);
});
test('Arama HTML ve otomatik tamamlama JSON biçimi bozuksa hata görünür', async t => {
  t.mock.method(globalThis, 'fetch', async (url: URL) => url.pathname === '/autocomplete'
    ? Response.json({ result: { groups: {} } }) : new Response('<html>unknown layout</html>'));
  assert.equal((await search('yeni biçim')).structuredContent.error_code, 'PARSE_ERROR');
  assert.equal((await executeMcpTool('akakce_autocomplete', { query: 'test' })).structuredContent.error_code, 'PARSE_ERROR');
});
test('Doğrulama sayfası boş arama veya stoksuz ürün sayılmaz', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<title>Attention Required!</title>'));
  for (const r of [await search('RX 9990'), await detail('6304')]) {
    assert.equal(r.structuredContent.error_code, 'UPSTREAM_BLOCKED');
  }
});
test('Belirtilen kısa bekleme süresinden sonra başarılı yeniden deneme', async t => {
  let n = 0;
  t.mock.method(globalThis, 'fetch', async () => n++ ? new Response(page(hit(6351))) :
    new Response('', { status: 429, headers: { 'retry-after': '0.005' } }));
  assert.equal((await search('yenile')).structuredContent.totalParsed, 1);
  assert.equal(n, 2);
});
test('Uzun bekleme isteyen sunucuya art arda istek atılmaz', async t => {
  const load = t.mock.method(globalThis, 'fetch', async () =>
    new Response('', { status: 429, headers: { 'retry-after': '180' } }));
  assert.equal((await search('oran')).structuredContent.error_code, 'RATE_LIMITED');
  assert.equal(load.mock.callCount(), 1);
});
test('İkinci sayfada istek sınırı, yeniden deneme ve tekrarsız devam', async t => {
  let blocked = true;
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (!url.searchParams.get('p')) return new Response(page(hit(6400), 2));
    if (blocked) return new Response('', { status: 429 });
    return new Response(page(hit(6400) + hit(6401)));
  });
  const first = (await search('tekrar', { fetchAll: true })).structuredContent;
  assert.equal(first.rateLimited, true);
  assert.equal(first.nextAkakcePage, 2);
  assert.equal(first.fetchedAll, false);
  assert.equal(first.totalParsed, 1);
  assert.deepEqual(first.warnings, ['PARTIAL_SEARCH']);
  blocked = false;
  const done = (await search('tekrar', { fetchAll: true })).structuredContent;
  assert.equal(done.fetchedAll, true);
  assert.equal(done.nextAkakcePage, null);
  assert.equal(done.totalParsed, 2);
  assert.deepEqual(done.warnings, []);
});
test('Takılı kalan sayfalayıcı döngüye girmez', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(page(hit(6405), 50)));
  const r = (await search('tekrarlı', { limit: 2 })).structuredContent;
  assert.equal(r.totalParsed, 1);
  assert.deepEqual(r.warnings, ['PARTIAL_SEARCH']);
  assert.equal(calls.mock.callCount(), 2);
});
test('16 sayfalık blok ve devam numarası, son blokta tam sonuç', async t => {
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const p = Number(url.searchParams.get('p') ?? 1);
    return new Response(page(hit(6500 + p), 18));
  });
  const first = (await search('blok', { fetchAll: true })).structuredContent;
  assert.equal(first.totalParsed, 16);
  assert.equal(first.nextAkakcePage, 17);
  assert.equal(first.fetchedAll, false);
  const second = (await search('blok', { fetchAll: true, startAkakcePage: 17 })).structuredContent;
  assert.equal(second.totalParsed, 2);
  assert.equal(second.fetchedAll, true);
  assert.equal(second.nextAkakcePage, null);
});
test('Karşılaştırmada tam ve kısmi sağlayıcı hataları ayırt edilir', async t => {
  let failBoth = false;
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    if (url.pathname === '/arama/') return new Response(page(hit(6600) + hit(6601)));
    if (url.pathname.includes('6600') || failBoth) return new Response('', { status: 403 });
    return new Response(product(offer('Tek', '300')));
  });
  const run = () => executeMcpTool('akakce_compare_product_prices', { query: 'karma', forceRefresh: true });
  const mixed = await run();
  assert.ok(!mixed.isError);
  assert.equal(mixed.structuredContent.comparedCount, 1);
  assert.equal(mixed.structuredContent.failedCount, 1);
  failBoth = true;
  const failed = await run();
  assert.ok(failed.isError);
  assert.equal(failed.structuredContent.failedCount, 2);
  assert.equal(failed.structuredContent.comparedCount, 0);
  assert.equal(failed.structuredContent.error_code, 'UPSTREAM_BLOCKED');
});
test('Aktüel kataloğundaki 7 araç ve fiyat karşılaştırması', async t => {
  const bim = '<div class="product col-6"><h2 class="subTitle">Test</h2><h2 class="title">Süt</h2>' +
    '<div class="text quantify">54,</div><span class="number">95</span></div>';
  t.mock.method(globalThis, 'fetch', async (url: URL | string) => new Response(
    String(url).includes('bim.com.tr') ? bim + bim : page(hit(6701, 'Test Süt'))));
  const call = async (name: string, extra = {}) => {
    const result = await executeMcpTool('aktuel_' + name, { market: 'bim', ...extra });
    assert.ok(!result.isError, JSON.stringify(result.structuredContent));
    return result.structuredContent;
  };
  assert.equal((await call('bu_hafta')).totalProducts, 1);
  assert.equal((await call('urun_ara', { query: 'süt' })).totalMatched, 1);
  assert.equal((await call('kategori', { kategori: 'hepsi' })).totalMatched, 1);
  assert.equal((await call('takvim')).market, 'bim');
  assert.equal((await call('liste_tara', { items: ['süt'] })).estimatedMinBasketTry, 54.95);
  assert.equal((await call('brosurler')).brochureCount, 0);
  const ref = (await call('piyasa_karsilastir', { query: 'süt' })).akakceReference as { topOnlineMatches: unknown[] };
  assert.equal(ref.topOnlineMatches.length, 1);
});
test('Geç blokta sayfa numarası yeniden 1’e dönmez', async t => {
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const p = Number(url.searchParams.get('p') ?? 1);
    return new Response(page(hit(7200 + p), 62));
  });
  const d = (await search('son blok', { fetchAll: true, startAkakcePage: 61 })).structuredContent;
  assert.equal(d.totalParsed, 2);
  assert.equal(d.fetchedAll, true);
  assert.equal(d.nextAkakcePage, null);
});
test('Kargo gün sayısı ücret sayılmaz', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(product(offer('K', '45', '', '2 iş günü'))));
  const d = (await detail('7400')).structuredContent;
  assert.equal((d.cheapestOffer as { shippingTry?: number }).shippingTry, undefined);
});
test('Yönlendirme döngüsünde istek sayısı sınırlıdır', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    new Response('', { status: 302, headers: { location: '/test/loop,7500.html' } }));
  assert.equal((await detail('7500')).structuredContent.error_code, 'UPSTREAM_HTTP_ERROR');
  assert.equal(mock.mock.callCount(), 5);
});
