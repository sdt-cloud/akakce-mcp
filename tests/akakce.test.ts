import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertAkakceUrl } from '../src/mcp/akakceClient.ts';
import { executeMcpTool, listMcpTools, parseToolArgs } from '../src/mcp/tools.ts';

test('Akakçe ve aktüel araçlarının tamamı listelenir', () => {
  const names = listMcpTools().map((t) => t.name);
  for (const n of ['akakce_search', 'akakce_get_product_offers', 'akakce_get_price_history', 'akakce_autocomplete', 'akakce_compare_product_prices', 'aktuel_urun_ara']) {
    assert.ok(names.includes(n), n);
  }
  assert.equal(new Set(names).size, names.length, 'araç adları benzersiz olmalı');
});

test('yalnızca HTTPS akakce.com adreslerine izin verilir', () => {
  assert.equal(assertAkakceUrl('https://www.akakce.com/arama/?q=x').hostname, 'www.akakce.com');
  for (const bad of ['http://www.akakce.com/', 'https://akakce.com.evil.com/', 'https://www.akakce.com:8443/', 'https://u:p@www.akakce.com/', 'https://169.254.169.254/']) {
    assert.throws(() => assertAkakceUrl(bad), bad);
  }
});

test('akakce_search parametreleri doğrulanır', () => {
  const a = parseToolArgs('akakce_search', { query: ' iphone ', limit: '5000' });
  assert.equal(a.query, 'iphone');
  assert.equal(a.limit, 2500);
  assert.equal(a.sortBy, 'popularity');
  assert.throws(() => parseToolArgs('akakce_search', { query: '' }));
  assert.equal(parseToolArgs('akakce_compare_product_prices', { query: 'x', topProducts: 99 }).topProducts, 5);
});

test('ürün detayında Akakçe dışı adres ağ isteği atılmadan reddedilir', async () => {
  const res = await executeMcpTool('akakce_get_product_offers', { productUrlOrId: 'https://example.com/x' });
  assert.equal(res.isError, true);
  assert.match(String(res.structuredContent.error), /Akakçe/);
});
