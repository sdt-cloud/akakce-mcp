import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { daysFor, metric, summarize } from '../src/stats/metrics.ts';
import { command, record, report } from '../src/stats/store.ts';
import handler from '../api/stats.ts';
import { HttpGuard, runRequest } from '../src/mcp/httpGuard.ts';

const key = 'a'.repeat(43);
const now = Date.parse('2026-12-31T20:59:59Z');
const req = {
  method: 'tools/call',
  id: 1,
  params: { name: 'akakce_search', arguments: { query: 'private text' } },
};
const ok = { result: { structuredContent: { products: [{ title: 'LCD 27', productId: '345' }] } } };
const make = (time: number) => metric(req, ok, 37, 'ChatGPT/secret', '192.0.2.2', key, time);

test('Istanbul day boundaries, source rotation and privacy', () => {
  assert.deepEqual(daysFor(2, now + 1000), ['2026-12-31', '2027-01-01']);
  const a = make(now);
  assert.equal(a.source, make(now - 3000).source);
  assert.notEqual(a.source, make(now + 1000).source);
  assert.equal(a.fields.c23, 1);
  assert.equal(make(now + 1000).fields.c0, 1);
  assert.equal(a.product, 'LCD 27');
  assert.doesNotMatch(JSON.stringify(command(a)), /private text|secret|192\.0\.2\.2|aaaaaaa/);
  assert.equal(
    metric(
      req,
      { result: { structuredContent: { products: [{ productId: '1', title: 'a@example.org' }] } } },
      2,
      '',
      'unknown',
      key,
    ).product,
    '',
  );
});

test('protocol, notifications, empty searches, RPC failures and MCP errors stay distinct', () => {
  const m = (body: unknown, result: unknown) => metric(body, result, 1, 'other', 'unknown', key, now);
  assert.equal(m({ method: 'initialize' }, {}).fields.initializations, 1);
  assert.equal(m({ method: 'tools/call' }, null).fields.calls, undefined);
  assert.equal(m(req, { result: { structuredContent: { products: [] } } }).fields.empty, 1);
  assert.equal(m(req, { error: { code: -32602 } }).fields['error:RPC_ERROR'], 1);
  const error = m(req, {
    result: { isError: true, structuredContent: { error_code: 'NETWORK_ERROR' } },
  });
  assert.equal(error.fields.errors, 1);
  assert.equal(error.fields['error:NETWORK_ERROR'], 1);
  const unknown = m(
    { ...req, params: { name: 'sensitive' } },
    { result: { isError: true, structuredContent: { error_code: 'sensitive' } } },
  );
  assert.doesNotMatch(JSON.stringify(unknown), /sensitive/);
  const stats = summarize(
    daysFor(2, now),
    [{ ...make(now).fields, 'product:LCD 27': 1, unique: 2 }, error.fields],
    now,
  );
  assert.equal(stats.calls, 2);
  assert.equal(stats.searches, 2);
  assert.equal(stats.sources, 1);
  assert.equal(stats.averageMs, 19);
  assert.equal(stats.products[0].label, 'LCD 27');
  assert.equal(stats.clients.length, 2);
  assert.equal(stats.tools[0].count, 2);
});

test('an observer failure cannot change the MCP response', async () => {
  let data = '';
  const response = {
    writeHead() {
      return this;
    },
    end(body: string) {
      data = body;
    },
  } as unknown as ServerResponse;
  const request = {
    body: { method: 'ping', id: 3, jsonrpc: '2.0' },
    headers: {},
  } as unknown as IncomingMessage;
  await runRequest(request, response, new HttpGuard().enter('test')!, () => {
    throw new Error('storage offline');
  });
  assert.deepEqual(JSON.parse(data), { id: 3, jsonrpc: '2.0', result: {} });
});

test('session, origin, range allowlist, preview isolation and Redis failures', async (t) => {
  const env = process.env;
  process.env = {
    ...env,
    VERCEL_ENV: 'production',
    STATS_ADMIN_KEY: key,
    KV_REST_API_URL: 'https://test.upstash.io',
    KV_REST_API_TOKEN: 'example',
  };
  t.after(() => {
    process.env = env;
  });
  let reads = 0;
  const mock = t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    reads++;
    const commands = JSON.parse(String(options.body));
    return Response.json(commands.map(() => ({ result: ['requests', '2', 'calls', '1', 'ms', '31'] })));
  });
  const post = async (body: unknown, cookie = '', origin = 'https://test.local') => {
    const request = {
      method: 'POST',
      headers: { host: 'test.local', origin, cookie, 'content-type': 'application/json' },
      body,
    };
    const out = { status: 0, header: '', data: '' };
    const response = {
      setHeader(k: string, v: string) {
        if (k === 'Set-Cookie') out.header = v;
      },
      writeHead(status: number) {
        out.status = status;
      },
      end(s: string) {
        out.data = s;
      },
    };
    await handler(request as unknown as IncomingMessage, response as unknown as ServerResponse);
    return out;
  };
  const query = { action: 'report', days: 1 };
  assert.equal((await post(query)).status, 401);
  assert.equal((await post({ action: 'login', key: 'wrong' })).status, 401);
  assert.equal((await post({ action: 'login', key }, '', 'https://other.test')).status, 403);
  const text = JSON.stringify({ action: 'login', key });
  assert.equal((await post(text)).status, 200);
  assert.equal((await post(Buffer.from(text))).status, 200);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post(undefined)).status, 400);
  assert.equal((await post({ action: 'login', key: key + 'x' })).status, 401);
  const login = await post({ action: 'login', key });
  assert.match(login.header, /HttpOnly; Secure; SameSite=Strict/);
  assert.ok(!login.header.includes(key));
  const session = login.header.split(';')[0];
  assert.equal((await post(query, session + '!')).status, 401);
  assert.equal((await post({ ...query, days: 31 }, session)).status, 400);
  assert.equal(reads, 0);
  assert.equal(JSON.parse((await post(query, session)).data).calls, 1);
  assert.equal((await report(7)).series.length, 7);
  assert.match((await post({ action: 'logout' }, session)).header, /Max-Age=0/);
  process.env.VERCEL_ENV = 'preview';
  await record(req, ok, 1, '', 'unknown');
  assert.equal((await post(query, session)).status, 503);
  assert.equal(reads, 2);
  process.env.VERCEL_ENV = 'production';
  mock.mock.mockImplementation(async () => Response.json([{ error: 'failure' }]));
  assert.equal((await post(query, session)).status, 503);
  await assert.doesNotReject(record(req, ok, 1, '', 'unknown'));
  delete process.env.STATS_ADMIN_KEY;
  assert.equal((await post({ action: 'login', key })).status, 503);
});
