import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import handler from '../api/mcp.ts';
import { listMcpTools, listMcpResources } from '../src/mcp/tools.ts';

async function post(body: unknown, method = 'POST', headers: Record<string, string> = {}) {
  let status = 0, payload = '';
  const sent: Record<string, string> = {};
  const response = {
    writeHead(code: number, extra: object) { status = code; Object.assign(sent, extra); return this; },
    setHeader(name: string, value: string) { sent[name] = value; },
    end(text = '') { payload = text; },
  };
  await handler({ method, headers: { host: 'example.test', 'content-type': 'application/json', ...headers }, body } as Parameters<typeof handler>[0],
    response as unknown as Parameters<typeof handler>[1]);
  return { status, sent, data: payload ? JSON.parse(payload) : null };
}
const rpc = (method: string, params: unknown = {}, id: unknown = 0) => ({ jsonrpc: '2.0', id, method, params });

for (const [name, body, status, code] of [
  ['bozuk JSON', '{', 400, -32700], ['null', null, 400, -32600], ['dizi', [], 400, -32600],
  ['sürüm', { ...rpc('ping'), jsonrpc: '1.0' }, 400, -32600],
  ['kimlik nesne', rpc('ping', {}, {}), 400, -32600], ['kimlik boolean', rpc('ping', {}, true), 400, -32600],
  ['ondalık kimlik', rpc('ping', {}, 4.1), 400, -32600], ['boş yöntem', rpc(''), 400, -32600],
  ['bilinmeyen yöntem', rpc('missing'), 200, -32601], ['params dizi', rpc('ping', []), 200, -32602],
  ['params null', rpc('ping', null), 200, -32602], ['araç adı eksik', rpc('tools/call'), 200, -32602],
  ['args metin', rpc('tools/call', { name: 'akakce_search', arguments: 'a' }), 200, -32602],
  ['args dizi', rpc('tools/call', { name: 'akakce_search', arguments: [] }), 200, -32602],
  ['uri eksik', rpc('resources/read'), 200, -32602],
  ['kaynak yok', rpc('resources/read', { uri: 'mcp://missing' }), 200, -32002],
] as const) {
  test('HTTP hata sözleşmesi – ' + name, async () => {
    const r = await post(body);
    assert.equal(r.status, status);
    assert.equal(r.data.error.code, code);
    assert.equal(r.sent['Cache-Control'], 'no-store');
    assert.equal(r.data.jsonrpc, '2.0');
    assert.ok([null, 0].includes(r.data.id));
  });
}

test('HTTP yöntem, kaynak ve sürüm sınırları', async () => {
  const r = await post(null, 'GET');
  assert.equal(r.status, 405);
  assert.equal(r.sent.Allow, 'POST');
  assert.equal((await post(rpc('ping'), 'POST', { origin: 'https://other.test' })).status, 403);
  assert.equal((await post(rpc('ping'), 'POST', { origin: 'https://example.test' })).status, 200);
  assert.equal((await post(rpc('ping'), 'POST', { 'mcp-protocol-version': '2001' })).status, 400);
});
test('Bildirimlerin yanıt gövdesi yoktur ve araç çalıştırmaz', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  for (const method of ['notifications/initialized', 'tools/call']) {
    const r = await post({ method, jsonrpc: '2.0', params: { name: 'akakce_search', arguments: { query: 'x' } } });
    assert.equal(r.status, 202);
    assert.equal(r.data, null);
  }
  assert.equal(calls.mock.callCount(), 0);
});
for (const protocolVersion of ['2025-11-25', '2025-06-18', '2025-03-26', 'unknown']) {
  test('initialize – ' + protocolVersion, async () => {
    const r = await post(JSON.stringify(rpc('initialize', { protocolVersion }, 'bir')));
    assert.equal(r.data.id, 'bir');
    assert.equal(r.data.result.protocolVersion, protocolVersion === 'unknown' ? '2025-11-25' : protocolVersion);
    assert.ok(r.data.result.capabilities.tools);
    assert.ok(r.data.result.capabilities.resources);
  });
}
test('Kayıtlı araç ve kaynak listeleri, yerel bilgi kaynakları', async () => {
  const tools = (await post(rpc('tools/list'))).data.result.tools;
  assert.deepEqual(tools, JSON.parse(JSON.stringify(listMcpTools())));
  assert.equal(tools.length, 12);
  const resources = (await post(rpc('resources/list'))).data.result.resources;
  assert.deepEqual(resources, listMcpResources());
  for (const { uri } of resources) {
    if (uri.includes('takvim')) continue;
    const r = await post(rpc('resources/read', { uri }));
    const body = r.data.result.contents[0];
    assert.equal(body.uri, uri);
    assert.doesNotThrow(() => JSON.parse(body.text));
  }
});
test('12 araç geçersiz parametreyi ağa çıkmadan reddeder', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  for (const { name } of listMcpTools()) {
    const args = { query: {}, productUrlOrId: false, market: 'unknown', items: [null] };
    const r = await post(rpc('tools/call', { name, arguments: args }));
    assert.equal(r.data.result.isError, true, name);
    assert.equal(r.data.result.structuredContent.error_code, 'INVALID_ARGUMENT', name);
  }
  assert.equal(calls.mock.callCount(), 0);
});
test('stdio bozuk satırdan sonra devam eder ve EOF öncesi tüm çıktı yazılır', () => {
  const lines = ['{', 'null', '', '{"jsonrpc":"2.0","method":"notifications/initialized"}',
    JSON.stringify(rpc('tools/call', { name: 'akakce_search', arguments: {} }, 'invalid')),
    ...Array.from({ length: 1000 }, (_, i) => JSON.stringify(rpc(i % 25 ? 'ping' : 'tools/list', {}, i)))];
  const proc = spawnSync(process.execPath, ['--import', 'tsx', 'src/stdio.ts'], {
    input: lines.join('\r\n'), encoding: 'utf8', timeout: 15000, maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(proc.status, 0, proc.stderr);
  const records = proc.stdout.trim().split('\n').map(x => JSON.parse(x));
  assert.equal(records.length, 1003);
  assert.deepEqual(records.filter(x => x.id === null).map(x => x.error.code).sort(), [-32600, -32700]);
  assert.equal(records.find(x => x.id === 'invalid').result.structuredContent.error_code, 'INVALID_ARGUMENT');
  const ok = records.filter(x => typeof x.id === 'number');
  assert.equal(new Set(ok.map(x => x.id)).size, 1000);
  assert.equal(ok.filter(x => x.result.tools?.length === 12).length, 40);
});
