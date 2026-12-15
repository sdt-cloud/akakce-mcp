import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test } from 'node:test';
import handler from '../api/mcp.ts';
import { HttpGuard, clientKey, localHostAllowed } from '../src/mcp/httpGuard.ts';
import { readText, upstreamFetch, withRequestBudget } from '../src/mcp/upstream.ts';
import { executeMcpTool, listMcpResources } from '../src/mcp/tools.ts';
import { getRecentParserWarnings } from '../src/utils/parserHealth.ts';

function request(ip: string, headers: Record<string, string> = {}) {
  return { method: 'POST', headers: { host: 'example.test', 'content-type': 'application/json', ...headers },
    socket: { remoteAddress: ip } } as unknown as IncomingMessage;
}
function rpc(method: string, params: object = {}) {
  return { jsonrpc: '2.0', id: 42, method, params };
}
async function post(ip: string, body: unknown, headers: Record<string, string> = {}) {
  const resHeaders: Record<string, string> = {};
  let status = 0, content = '';
  const res = {
    setHeader(n: string, v: string) { resHeaders[n] = v; },
    writeHead(s: number, h: object) { status = s; Object.assign(resHeaders, h); return this; },
    end(value = '') { content = value; },
  };
  await handler(Object.assign(request(ip, headers), { body }), res as unknown as ServerResponse);
  return { status, headers: resHeaders, data: content && JSON.parse(content) };
}
const info = '<h1>Ürün</h1><ul id="PL"><li><span class="pt_v8">36 TL</span></li></ul>';

test('Kota, adres ve zaman aralığına göre ayrılır', () => {
  const guard = new HttpGuard(2, 2);
  assert.ok(guard.enter('A', 0));
  assert.ok(guard.enter('A', 10));
  assert.equal(guard.enter('A', 59_999), undefined);
  assert.ok(guard.enter('B', 59_999));
  assert.equal(guard.enter('C', 59_999), undefined);
  assert.equal(guard.enter('A', 59_999), undefined);
  assert.ok(guard.enter('A', 60_000));
  assert.ok(guard.enter('C', 120_000));
});
test('Adres sınırı ve işlem sınırı dolduğunda diğer adreslere ayrılan kapasite korunur', () => {
  const guard = new HttpGuard();
  const users = ['A', 'B', 'C', 'D'].map(k => guard.enter(k, 0)!);
  const held = users.slice(0, 3).flatMap(u => Array.from({ length: 4 }, () => guard.acquire(u, 1, 0)!));
  assert.ok(held.every(Boolean));
  assert.equal(guard.acquire(users[3], 1, 0), undefined);
  held[0]();
  assert.equal(guard.acquire(users[1], 1, 0), undefined);
  assert.ok(guard.acquire(users[3], 1, 0));
});
test('Toplu iş kotası sıfırlanır ve sürmekte olan işlemler korunur', () => {
  const guard = new HttpGuard();
  const user = guard.enter('A', 1)!;
  for (let i = 0; i < 10; i++) guard.acquire(user, 3, 1)!();
  assert.equal(guard.acquire(user, 1, 1), undefined);
  assert.ok(guard.acquire(guard.enter('A', 60_001)!, 1, 60_001));
});
test('Vekil bilgisi yalnızca platform ortamında kullanılır', () => {
  const req = request('192.0.2.1', { 'x-forwarded-for': '192.0.2.2', 'x-vercel-forwarded-for': '192.0.2.3' });
  assert.equal(clientKey(req, false), '192.0.2.1');
  assert.equal(clientKey(req, true), '192.0.2.3');
  assert.equal(clientKey(request('::ffff:192.0.2.1'), false), '192.0.2.1');
  assert.equal(clientKey(request('2001:db8::1')), clientKey(request('2001:db8::2')));
});
test('Yerel sunucu yalnızca kendi adını ve yapılandırılmış adresi kabul eder', () => {
  for (const host of ['localhost:3000', '[::1]', '127.0.0.1:9000']) assert.ok(localHostAllowed(host, ''));
  assert.ok(localHostAllowed('app.example', 'https://app.example'));
  for (const host of ['other.example', 'localhost.example', undefined]) assert.ok(!localHostAllowed(host, ''));
});
test('5.000 yerel HTTP çağrısında ilk 60 istekten sonra 429 ile bekleme bilgisi döner', async t => {
  const f = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  const batch = await Promise.all(Array.from({ length: 5000 }, () => post('192.0.2.6', rpc('ping'))));
  assert.equal(batch.filter(r => r.status === 200).length, 60);
  assert.equal(batch.filter(r => r.status === 429 && r.headers['Retry-After'] === '60' &&
    r.data.error.data.error_code === 'RATE_LIMITED').length, 4940);
  assert.equal((await post('192.0.2.7', rpc('ping'))).status, 200);
  assert.equal(f.mock.callCount(), 0);
});
test('Uzun süren görevlerin eşzamanlılık sınırı ve hata sonrası serbest bırakma', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => {
    await new Promise(resolve => setTimeout(resolve, 5));
    throw new Error('sensitive-test-value');
  });
  const run = (n: number) => post('192.0.2.8', rpc('tools/call', {
    name: 'akakce_get_product_offers', arguments: { productUrlOrId: String(910000 + n) },
  }));
  const results = await Promise.all(Array.from({ length: 100 }, (_, i) => run(i)));
  assert.equal(calls.mock.callCount(), 4);
  assert.equal(results.filter(r => r.status === 429).length, 96);
  assert.ok(!JSON.stringify(results).includes('sensitive-test-value'));
  const same = () => post('192.0.2.9', rpc('tools/call', {
    name: 'akakce_get_product_offers', arguments: { productUrlOrId: '915000' },
  }));
  for (let i = 0; i < 6; i++) assert.equal((await same()).data.result.isError, true);
});
test('Pahalı isteğin kotası dolduğunda ping ve diğer kullanıcı çalışır', async t => {
  const load = t.mock.method(globalThis, 'fetch', async () => new Response('ürün bulunamadı'));
  const message = rpc('tools/call', { name: 'akakce_search', arguments: {
    query: 'RX 9000', fetchAll: 'true', forceRefresh: 'true',
  } });
  for (let i = 0; i < 7; i++) assert.equal((await post('192.0.2.10', message)).status, 200);
  assert.equal((await post('192.0.2.10', message)).status, 429);
  assert.equal(load.mock.callCount(), 7);
  assert.equal((await post('192.0.2.10', rpc('ping'))).status, 200);
  assert.equal((await post('192.0.2.11', message)).status, 200);
});
test('Büyük veya uyumsuz gövdeler, yanlış kaynak ve başlıklar', async () => {
  const run = (headers = {}, body: unknown = rpc('ping')) => post('192.0.2.12', body, headers);
  assert.equal((await run({ 'content-type': 'text/plain' })).status, 415);
  assert.equal((await run({ 'content-encoding': 'gzip' })).status, 415);
  assert.equal((await run({ 'content-length': '32769' })).status, 413);
  assert.equal((await run({}, { data: 'ğ'.repeat(17000) })).status, 413);
  assert.equal((await run({}, { ...rpc('ping'), id: 'x'.repeat(257) })).status, 413);
  assert.equal((await run({ origin: 'null' })).status, 403);
  const r = await run({ 'content-type': 'application/json; charset=utf-8' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['Cache-Control'], 'no-store');
  assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
});
test('Ortak ürün geçmişi listelenmez ve doğrudan okunamaz', async t => {
  const urls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => { urls.push(url.href); return new Response(info); });
  const uri = 'mcp://akakce/cache/recent';
  assert.ok(!listMcpResources().some(r => r.uri === uri));
  await post('192.0.2.15', rpc('tools/call', { name: 'akakce_get_product_offers',
    arguments: { productUrlOrId: 'https://www.akakce.com/item/deneme,9800.html?ref=private#private' } }));
  const r = await post('192.0.2.16', rpc('resources/read', { uri }));
  assert.equal(r.data.error.code, -32002);
  assert.ok(!JSON.stringify(r.data).includes('deneme'));
  await executeMcpTool('akakce_get_product_offers', { productUrlOrId: '9800' });
  assert.equal(urls.length, 2);
  assert.ok(!urls.join('').includes('private'));
  assert.ok(!urls[1].includes('deneme'));
});
test('Arama ayrıştırma uyarılarında sorgu metni tutulmaz', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async () => new Response('x'.repeat(22000)));
  const result = await executeMcpTool('akakce_search', { query: 'private-test' });
  assert.equal(result.structuredContent.error_code, 'PARSE_ERROR');
  assert.ok(!JSON.stringify(getRecentParserWarnings()).includes('private-test'));
  assert.ok(!JSON.stringify(warn.mock.calls[0].arguments).includes('private-test'));
});
test('Katalog yönlendirmesi yalnız izin verilen mağazalarda kalır', async t => {
  const load = t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    assert.equal(init.redirect, 'manual');
    return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/item' } });
  });
  const r = await executeMcpTool('aktuel_bu_hafta', { market: 'bim', forceRefresh: true });
  assert.equal(load.mock.callCount(), 1);
  assert.equal(r.structuredContent.error_code, 'UPSTREAM_HTTP_ERROR');
});
test('Uzak yanıt boyutu akış sırasında denetlenir', async () => {
  assert.equal(await readText(new Response('çığ')), 'çığ');
  await assert.rejects(() => readText(new Response(new Uint8Array(6 * 1024 * 1024 + 1))),
    { code: 'UPSTREAM_HTTP_ERROR' });
});
test('Araç çağrısı dış istek bütçesini aşamaz ve bütçeler birbirinden bağımsızdır', async t => {
  const load = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  const run = () => upstreamFetch(new URL('https://example.test/'), {});
  await withRequestBudget(async () => {
    for (let i = 0; i < 40; i++) await run();
    await assert.rejects(run, { code: 'RATE_LIMITED' });
  });
  await withRequestBudget(run);
  assert.equal(load.mock.callCount(), 41);
});
test('Örnek genelinde 120 işlem puanı adresler arasında paylaşılır', () => {
  const guard = new HttpGuard();
  for (let i = 0; i < 4; i++) {
    const client = guard.enter(String(i), 0)!;
    for (let j = 0; j < 30; j++) guard.acquire(client, 1, 0)!();
  }
  const last = guard.enter('last', 0)!;
  assert.equal(guard.acquire(last, 1, 0), undefined);
  assert.ok(guard.acquire(last, 1, 60000));
});
test('Çağrı başına toplam yanıt bütçesi ve yeni çağrıda toparlanma', async () => {
  const chunk = new Uint8Array(5 * 1024 * 1024);
  await withRequestBudget(async () => {
    for (let i = 0; i < 6; i++) await readText(new Response(chunk));
    await assert.rejects(() => readText(new Response(chunk)), { code: 'UPSTREAM_HTTP_ERROR' });
  });
  assert.equal(await withRequestBudget(() => readText(new Response('ok'))), 'ok');
});
test('Dış bağlantı kotası farklı çağrılara da uygulanır', async t => {
  const now = Date.now() + 120000;
  t.mock.method(Date, 'now', () => now);
  const load = t.mock.method(globalThis, 'fetch', async () => new Response(null));
  const run = () => withRequestBudget(() => upstreamFetch(new URL('https://example.test/'), {}));
  for (let i = 0; i < 240; i++) await run();
  await assert.rejects(run, { code: 'RATE_LIMITED' });
  assert.equal(load.mock.callCount(), 240);
});
