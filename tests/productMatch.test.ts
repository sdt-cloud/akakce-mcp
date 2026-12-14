import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProductMatcher } from '../src/mcp/productMatch.ts';
import { executeMcpTool } from '../src/mcp/tools.ts';

test('GPU kodu marka, boşluk, bellek ve model eklerini ayırır', () => {
  const { matches } = createProductMatcher('Rx9060xt');
  for (const title of ['PowerColor Reaper Radeon RX9060XT 8GB', 'XFX Swift RX 9060 XT Dual Fan GDDR6 16 GB',
    'Gigabyte RX 9060XT GDDR6 Üçlü Fan', 'ASRock RX9060 XT Steel Legend OC 8GB']) {
    assert.ok(matches(title), title);
  }
  for (const title of ['RX 9060 8GB', 'RX 9060 XTX 8GB', 'RX 9070 XT 16 GB Ekran Kartı',
    'RX9060XT Ekran Kartı Fanı', 'RX9060XT için dikey montaj 8 GB', 'RX 9060 XT ekran kartı OEM paket']) {
    assert.equal(matches(title), false, title);
  }
  assert.equal(createProductMatcher('RX 9060 XT 16 GB').matches('RX 9060 XT 8GB GDDR6'), false);
  assert.equal(createProductMatcher('RTX 5070').matches('RTX5070 Ti 16GB GDDR7'), false);
  assert.equal(createProductMatcher('RX 9070').matches('RX 9070 GRE 12 GB Ekran Kartı'), false);
});

test('OEM yazmayan toplama bilgisayarlar ve farklı kategoriler de elenir', () => {
  const gpu = createProductMatcher('RX 9060 XT');
  assert.equal(gpu.matches('Monster Tulpar i5-14400F 16 GB 1 TB SSD RX9060XT'), false);
  assert.equal(gpu.matches('MSI Radeon RX9060XT 16GB GDDR6', 'https://www.akakce.com/oyun-bilgisayari/a,1.html'), false);
  assert.equal(gpu.matches('Xaser Ember RX 9060 XT Reaper 8GB AMD Ryzen 5 7500F DDR5'), false);
  const cpu = createProductMatcher('Ryzen 7 7800X3D');
  assert.ok(cpu.matches('AMD Ryzen 7 7800X3D Tray İşlemci'));
  assert.equal(cpu.matches('Ryzen 7 7800X3D / 32 GB DDR5 / 1 TB SSD'), false);
  assert.equal(cpu.matches('Ryzen 7 7800X3D uyumlu işlemci soğutucu'), false);
  assert.equal(createProductMatcher('Samsung 990 Pro SSD').matches('Samsung 990 Pro SSD OEM Paket'), false);
});

test('telefon, monitör ve fare aksesuarları sadece açıkça istendiğinde eşleşir', () => {
  const phone = createProductMatcher('iPhone 16 128 GB');
  assert.ok(phone.matches('Apple iPhone 16 128GB Siyah'));
  assert.equal(phone.matches('iPhone 16 Pro 128 GB'), false);
  assert.equal(phone.matches('iPhone 16 128 GB şeffaf kılıf'), false);
  assert.equal(createProductMatcher('AOC Q27G4XF').matches('AOC Q27G4XF ekran koruyucu'), false);
  assert.equal(createProductMatcher('Logitech G502').matches('Logitech G502 mouse pad'), false);
  assert.ok(createProductMatcher('iPhone 16 kılıf').matches('iPhone 16 silikon kılıf'));
  assert.ok(createProductMatcher('RX 9060 XT hazır sistem').matches('RX 9060 XT 16GB Ryzen 5 7500F hazır sistem'));
});

test('filtre sayfalamadan önce uygulanır, ilk sayfadaki sistemler yer kaplamaz', async t => {
  const item = (n: number, name: string) => '<li data-pr="' + n + '"><a href="/ekran-karti/x,' + n +
    '.html"><h3 class="pn_v8">' + name + '</h3></a><span class="pt_v9">35.000 TL</span></li>';
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.equal(url.searchParams.get('q')?.toUpperCase(), 'RX 9060 XT');
    if (url.searchParams.get('p') === '2') return new Response('<ul id="APL">' + item(3, 'RX 9060 XT 16GB') + '</ul>');
    return new Response('<ul id="APL">' + item(1, 'RX9060XT 16GB OEM') + item(2, 'RX 9060 XT hazır sistem') +
      '</ul><p class="pager_v9"><a title="Sayfa 2"></a></p>');
  });
  const d = (await executeMcpTool('akakce_search', { query: 'rx9060xt', limit: 1, forceRefresh: true })).structuredContent;
  assert.equal(d.excludedCount, 2);
  assert.equal(d.pagesFetched, 2);
  assert.equal((d.products as {productId: string}[])[0].productId, '3');
});

test('satıcıdaki OEM fiyatı tekil kartın en düşük fiyatı olamaz', async t => {
  const li = (price: number, title: string) => '<li><span class="pt_v8">' + price +
    ' TL</span><span class="pn_v8">' + title + '</span><span class="v_v8">Test</span></li>';
  t.mock.method(globalThis, 'fetch', async () => new Response('<h1>RX 9060 XT 16GB Ekran Kartı</h1><ul id="PL">' +
    li(9900, 'RX 9060 XT 16GB OEM Paket') + li(42000, 'Radeon RX9060XT 16GB') + '</ul>'));
  const d = (await executeMcpTool('akakce_get_product_offers', { productUrlOrId: '555' })).structuredContent;
  assert.equal(d.excludedOfferCount, 1);
  assert.equal(d.lowestPriceTry, 42000);
  assert.equal(d.offerCount, 1);
  assert.equal((d.cheapestOffer as {rank: number}).rank, 1);
});

test('uyumlu bellek ve anakartlı işlemci seti tekil ürün sayılmaz', () => {
  assert.equal(createProductMatcher('iPhone 16 128 GB').matches('iPhone 16 ile uyumlu 128 GB OTG USB Flash Bellek'), false);
  assert.equal(createProductMatcher('Ryzen 7 7800X3D').matches('Asus B650M Anakart + AMD Ryzen 7 7800X3D'), false);
});
