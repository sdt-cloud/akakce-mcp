import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { ipKeyGenerator } from 'express-rate-limit';
import { dispatch } from './dispatch.ts';
import { withRequestBudget } from './upstream.ts';

const minute = 60_000;
const maxBytes = 32 * 1024;
type Counter = { reset: number; calls: number; work: number; active: number };

function setting(value: string | undefined, fallback: number) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

// One bounded counter table per process. Never evict a live counter to admit a new address.
export class HttpGuard {
  private clients = new Map<string, Counter>();
  private active = 0;
  private sweepAt = 0;
  private remaining = 120;
  private reset = 0;
  constructor(private readonly calls = setting(process.env.MCP_RATE_LIMIT_PER_MIN, 60),
    private readonly capacity = 4096) {}

  enter(key: string, now = Date.now()) {
    if (this.sweepAt <= now) {
      for (const [ip, c] of this.clients) if (!c.active && c.reset <= now) this.clients.delete(ip);
      this.sweepAt = now + 5000;
    }
    let counter = this.clients.get(key);
    if (!counter) {
      if (this.clients.size >= this.capacity) return;
      counter = { reset: now + minute, calls: 0, work: 0, active: 0 };
      this.clients.set(key, counter);
    }
    if (now >= counter.reset) {
      counter.reset = now + minute;
      counter.calls = counter.work = 0;
    }
    if (counter.calls >= this.calls) return;
    counter.calls++;
    return counter;
  }

  acquire(client: Counter, weight: number, now = Date.now()) {
    if (now >= this.reset) {
      this.reset = now + minute;
      this.remaining = 120;
    }
    if (client.active >= 4 || this.active >= 12 || client.work + weight > 30 || this.remaining < weight) return;
    client.work += weight;
    this.remaining -= weight;
    client.active++;
    this.active++;
    return () => { client.active--; this.active--; };
  }
}

const guard = new HttpGuard();

export function clientKey(req: IncomingMessage, platform = process.env.VERCEL === '1') {
  const forwarded = platform && req.headers['x-vercel-forwarded-for'];
  const address = typeof forwarded === 'string' && isIP(forwarded.trim())
    ? forwarded.trim() : req.socket?.remoteAddress;
  return address && isIP(address) ? ipKeyGenerator(address) : 'unknown';
}

export function localHostAllowed(host: string | undefined, appUrl = process.env.APP_URL) {
  if (!host) return false;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i.test(host)) return true;
  try { return !!appUrl && new URL(appUrl).host === host; } catch { return false; }
}

function fail(res: ServerResponse, status: number, message: string, id: string | number | null = null) {
  const code = status === 429 || status === 502 ? -32000 : status === 400 ? -32700 : -32600;
  if (status === 429) res.setHeader('Retry-After', '60');
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message,
    ...(status === 429 ? { data: { error_code: 'RATE_LIMITED' } } : {}) } }));
}

export function beginRequest(req: IncomingMessage, res: ServerResponse, key: string) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const client = guard.enter(key);
  if (!client) return fail(res, 429, 'İstek sınırı aşıldı.');
  const { origin, host } = req.headers;
  if (!host || (origin !== undefined && origin !== 'https://' + host &&
      !(localHostAllowed(host, '') && origin === 'http://' + host))) {
    return fail(res, 403, 'Geçersiz kaynak.');
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.writeHead(405).end();
    return;
  }
  if (Number(req.headers['content-length']) > maxBytes) return fail(res, 413, 'İstek çok büyük.');
  const mime = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (mime !== 'application/json' || (req.headers['content-encoding'] ?? 'identity') !== 'identity') {
    return fail(res, 415, 'JSON gövdesi gerekli.');
  }
  return client;
}

function cost(body: { id?: unknown; method?: string; params?: {
  name?: string; uri?: string; arguments?: Record<string, unknown>;
} } | null) {
  if (body?.id == null) return 0;
  if (body?.method === 'resources/read' && body.params?.uri === 'mcp://aktuel/takvim/bu-hafta') return 3;
  if (body?.method !== 'tools/call') return 0;
  const params = body.params;
  const args = params?.arguments;
  if (!params?.name || typeof params.name !== 'string' ||
      (args !== undefined && (!args || typeof args !== 'object' || Array.isArray(args)))) return 0;
  const batch = params?.name === 'akakce_compare_product_prices' ||
    (typeof params?.name === 'string' && params.name.startsWith('aktuel_')) ||
    args?.fetchAll === true || args?.fetchAll === 'true';
  return (batch ? 3 : 1) + (args?.forceRefresh === true || args?.forceRefresh === 'true' ? 1 : 0);
}

export async function runRequest(req: IncomingMessage & { body?: unknown }, res: ServerResponse, client: Counter,
  observe?: (body: unknown, reply: unknown) => void) {
  let body;
  try {
    const raw = req.body;
    const data = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (data && Buffer.byteLength(data) > maxBytes) return fail(res, 413, 'İstek çok büyük.');
    body = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return fail(res, 400, 'Parse error');
  }
  if (typeof body?.id === 'string' && body.id.length > 256) return fail(res, 413, 'İstek kimliği çok uzun.');
  const weight = cost(body);
  const release = weight ? guard.acquire(client, weight) : undefined;
  if (weight && !release) return fail(res, 429, 'İşlem sınırı aşıldı.',
    typeof body?.id === 'string' || Number.isSafeInteger(body?.id) ? body.id : null);
  try {
    const result = await withRequestBudget(() => dispatch(body, req.headers['mcp-protocol-version']));
    // Only dispatched requests are measured. Telemetry must never change an MCP response.
    const dispatched: unknown = body;
    function notify(reply: unknown) {
      try { observe?.(dispatched, reply); } catch { /* optional adapter */ }
    }
    if (!result.data) { notify(null); res.writeHead(result.status).end(); return; }
    const data = JSON.stringify(result.data);
    if (Buffer.byteLength(data) > 3 * 1024 * 1024) {
      notify({ error: true });
      return fail(res, 502, 'Yanıt çok büyük. Daha küçük bir limit seçin.', result.data.id);
    }
    notify(result.data);
    res.writeHead(result.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(data);
  } finally {
    release?.();
  }
}
