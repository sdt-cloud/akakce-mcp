import { createHmac } from 'node:crypto';

export const tools = new Map([
  ['akakce_search', 'Ürün arama'],
  ['akakce_compare_product_prices', 'Fiyat karşılaştırma'],
  ['akakce_get_product_offers', 'Satıcı teklifleri'],
  ['akakce_get_price_history', 'Fiyat geçmişi'],
  ['akakce_autocomplete', 'Otomatik tamamlama'],
  ['aktuel_bu_hafta', 'Haftalık katalog'],
  ['aktuel_urun_ara', 'Aktüel ürün arama'],
  ['aktuel_kategori', 'Aktüel kategori'],
  ['aktuel_takvim', 'Aktüel takvim'],
  ['aktuel_liste_tara', 'Alışveriş listesi'],
  ['aktuel_brosurler', 'Broşürler'],
  ['aktuel_piyasa_karsilastir', 'Piyasa karşılaştırma'],
]);
const codes = new Set([
  'INVALID_ARGUMENT',
  'UNKNOWN_TOOL',
  'PRODUCT_NOT_FOUND',
  'PRODUCT_MISMATCH',
  'RATE_LIMITED',
  'UPSTREAM_HTTP_ERROR',
  'UPSTREAM_BLOCKED',
  'UPSTREAM_TIMEOUT',
  'NETWORK_ERROR',
  'PARSE_ERROR',
  'INTERNAL_ERROR',
]);
const dayMs = 86_400_000;

// Turkey uses UTC+3 throughout the year. All keys expire at a fixed local midnight.
export function dateParts(now: number) {
  const iso = new Date(now + 3 * 3_600_000).toISOString();
  const day = iso.slice(0, 10);
  return { day, hour: Number(iso.slice(11, 13)), end: Date.parse(day + 'T00:00:00+03:00') + dayMs };
}

function family(agent: string) {
  if (/chatgpt|openai/i.test(agent)) return 'ChatGPT / OpenAI';
  if (/claude|anthropic/i.test(agent)) return 'Claude';
  if (/gemini/i.test(agent)) return 'Gemini';
  if (/cursor/i.test(agent)) return 'Cursor';
  if (/copilot/i.test(agent)) return 'Copilot';
  if (/vscode|visual studio code/i.test(agent)) return 'VS Code';
  return 'Bilinmeyen';
}

function obj(x: unknown): Record<string, unknown> {
  return x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
}

function productTitle(response: Record<string, unknown>, tool: string) {
  const items =
    tool === 'akakce_search'
      ? response.products
      : tool === 'akakce_compare_product_prices'
        ? response.items
        : null;
  const item = obj(Array.isArray(items) ? items[0] : null);
  if (!/^\d{1,20}$/.test(String(item.productId)) || typeof item.title !== 'string') return '';
  const title = item.title.replace(/\s+/g, ' ').trim();
  if (/@|https?:|[<>]|\d{10,}|[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/i.test(title)) return '';
  return title.slice(0, 100);
}

// Allowlist only. Never send search strings, raw headers, client IDs or request/response bodies.
export function metric(
  body: unknown,
  reply: unknown,
  ms: number,
  agent: string,
  address: string,
  secret: string,
  now = Date.now(),
) {
  const { day, hour, end } = dateParts(now);
  const request = obj(body);
  const response = obj(reply);
  const result = obj(response.result);
  const content = obj(result.structuredContent);
  const fields: Record<string, number> = { requests: 1, ['r' + hour]: 1 };
  let product = '',
    source = '';
  if (request.method === 'tools/call' && request.id != null) {
    const name = obj(request.params).name;
    const tool = typeof name === 'string' && tools.has(name) ? name : 'unknown';
    const client = family(agent.slice(0, 512));
    fields.calls = fields['c' + hour] = fields['tool:' + tool] = fields['client:' + client] = 1;
    fields.ms = Math.max(0, Math.round(ms));
    if (address && address !== 'unknown') {
      source = createHmac('sha256', secret)
        .update(['source-v1', day, address, client].join('|'))
        .digest('hex')
        .slice(0, 24);
    }
    if (tool === 'akakce_search' || tool === 'akakce_compare_product_prices') fields.searches = 1;
    if (response.error || result.isError === true || !response.result) {
      const code =
        typeof content.error_code === 'string' && codes.has(content.error_code)
          ? content.error_code
          : response.error
            ? 'RPC_ERROR'
            : 'INTERNAL_ERROR';
      fields.errors = fields['e' + hour] = fields['error:' + code] = 1;
    } else {
      product = productTitle(content, tool);
      if (
        fields.searches &&
        ((Array.isArray(content.products) && !content.products.length) ||
          (Array.isArray(content.items) && !content.items.length))
      )
        fields.empty = 1;
    }
  } else {
    fields.protocol = 1;
    if (response.error) fields.protocolErrors = 1;
    if (request.method === 'initialize') fields.initializations = 1;
  }
  return { day, end, fields, product, source, now };
}

type Counts = Record<string, number>;
export function daysFor(n: number, now: number) {
  return Array.from({ length: n }, (_, i) => dateParts(now - (n - i - 1) * dayMs).day);
}

export function summarize(days: string[], rows: Counts[], now: number) {
  const totals: Counts = Object.create(null);
  let first = 0,
    last = 0;
  const unique: number[] = [];
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) totals[key] = (totals[key] || 0) + value;
    if (row.first) first = Math.min(first || Infinity, row.first);
    last = Math.max(last, row.last || 0);
    if (row.requests) unique.push(row.unique || 0);
  }
  function ranking(prefix: string) {
    return Object.entries(totals)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, count]) => {
        const name = key.slice(prefix.length);
        return { label: prefix === 'tool:' ? (tools.get(name) ?? 'Bilinmeyen araç') : name, count };
      })
      .sort((a, b) => b.count - a.count);
  }
  const series =
    days.length === 1
      ? Array.from({ length: dateParts(now).hour + 1 }, (_, i) => ({
          label: String(i).padStart(2, '0') + ':00',
          requests: totals['r' + i] || 0,
          calls: totals['c' + i] || 0,
          errors: totals['e' + i] || 0,
        }))
      : rows.map((row, i) => ({
          label: days[i],
          requests: row.requests || 0,
          calls: row.calls || 0,
          errors: row.errors || 0,
        }));
  return {
    now,
    first,
    last,
    days: days.length,
    series,
    requests: totals.requests || 0,
    calls: totals.calls || 0,
    searches: totals.searches || 0,
    empty: totals.empty || 0,
    errors: totals.errors || 0,
    averageMs: totals.calls ? Math.round(totals.ms / totals.calls) : null,
    sources: Math.round((unique.reduce((a, b) => a + b, 0) / Math.max(1, unique.length)) * 10) / 10,
    protocol: totals.protocol || 0,
    protocolErrors: totals.protocolErrors || 0,
    initializations: totals.initializations || 0,
    tools: ranking('tool:'),
    clients: ranking('client:'),
    products: ranking('product:').slice(0, 10),
    failures: ranking('error:'),
  };
}
