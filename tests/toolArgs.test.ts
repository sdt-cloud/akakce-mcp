import assert from 'node:assert/strict';
import { test } from 'node:test';
import { executeMcpTool, parseToolArgs, ToolArgumentError } from '../src/mcp/tools.ts';

test('varsayılan değerler uygulanır', () => {
  const a = parseToolArgs('aktuel_bu_hafta', {});
  assert.deepEqual(a, { market: 'hepsi', onlyActiveOrUpcoming: true, limitPerMarket: 60, forceRefresh: false });
});

test('string sayı ve boolean değerler tolere edilir, limitler sıkıştırılır', () => {
  const a = parseToolArgs('aktuel_bu_hafta', { limitPerMarket: '9999', forceRefresh: 'true' });
  assert.equal(a.limitPerMarket, 250);
  assert.equal(a.forceRefresh, true);
});

test('kategori ve category alias olarak çalışır', () => {
  assert.equal(parseToolArgs('aktuel_urun_ara', { query: 'x', kategori: 'mutfak' }).category, 'mutfak');
  assert.equal(parseToolArgs('aktuel_urun_ara', { query: 'x' }).category, 'hepsi');
});

test('liste tarama virgüllü string kabul eder', () => {
  assert.deepEqual(parseToolArgs('aktuel_liste_tara', { items: 'süt, ekmek ,, yumurta' }).items, ['süt', 'ekmek', 'yumurta']);
});

test('geçersiz enum değeri reddedilir', () => {
  assert.throws(() => parseToolArgs('aktuel_bu_hafta', { market: 'migros' }), ToolArgumentError);
  assert.throws(() => parseToolArgs('aktuel_piyasa_karsilastir', { query: '' }), ToolArgumentError);
});

test('executeMcpTool geçersiz parametrede ağ isteği atmadan isError döner', async () => {
  const res = await executeMcpTool('aktuel_takvim', { gun: 'pazartesi' });
  assert.equal(res.isError, true);
  assert.ok(Array.isArray(res.structuredContent.issues));
});

test('bilinmeyen araç isError döner', async () => {
  const res = await executeMcpTool('yok_boyle_arac', {});
  assert.equal(res.isError, true);
});
