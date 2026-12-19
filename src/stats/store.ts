import { daysFor, metric, summarize } from './metrics.ts';

const dayKey = (day: string) => 'akm:v1:{' + day + '}';

// A single atomic write per dispatch. Expirations are absolute, even on late writes.
// Bound high-cardinality product labels and keep the source set only for the current day.
const increment = `
local k = KEYS[1]
local t = tonumber(ARGV[1])
local midnight = tonumber(ARGV[2])
for i=5,#ARGV,2 do redis.call('HINCRBY',k,ARGV[i],ARGV[i+1]) end
if t < tonumber(redis.call('HGET',k,'first') or '9999999999999') then redis.call('HSET',k,'first',ARGV[1]) end
if t > tonumber(redis.call('HGET',k,'last') or '0') then redis.call('HSET',k,'last',ARGV[1]) end
if ARGV[3] ~= '' then
  local field = 'product:' .. ARGV[3]
  if redis.call('HEXISTS',k,field) == 1 or redis.call('HLEN',k) < 384 then
    redis.call('HINCRBY',k,field,1)
  end
end
if ARGV[4] ~= '' and tonumber(redis.call('HGET',k,'unique') or '0') < 50000 then
  if redis.call('SADD',KEYS[2],ARGV[4]) == 1 then redis.call('HINCRBY',k,'unique',1) end
  redis.call('EXPIREAT',KEYS[2],midnight+60)
end
redis.call('EXPIREAT',k,midnight+29*86400)
return 1`;

export function command(event: ReturnType<typeof metric>) {
  const key = dayKey(event.day);
  return [
    'EVAL',
    increment,
    '2',
    key,
    key + ':sources',
    String(event.now),
    String(event.end / 1000),
    event.product,
    event.source,
    ...Object.entries(event.fields).flat().map(String),
  ];
}

function config() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token || !/^https:\/\/[a-z0-9.-]+\.upstash\.io\/?$/i.test(url)) return;
  return { url: url.replace(/\/$/, ''), token };
}

async function pipeline(commands: string[][], timeout: number) {
  const connection = config();
  if (!connection) throw new Error('Stats unavailable');
  const response = await fetch(connection.url + '/pipeline', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    headers: { Authorization: 'Bearer ' + connection.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!response.ok) throw new Error('Stats HTTP ' + response.status);
  const data: unknown = await response.json();
  if (
    !Array.isArray(data) ||
    data.length !== commands.length ||
    data.some((entry) => !entry || entry.error || !('result' in entry))
  )
    throw new Error('Stats error');
  return data.map((entry) => entry.result as unknown);
}

export async function record(body: unknown, reply: unknown, ms: number, agent: string, address: string) {
  const secret = process.env.STATS_ADMIN_KEY;
  if (!secret || secret.length < 32 || process.env.VERCEL_ENV !== 'production') return;
  try {
    const event = metric(body, reply, ms, agent, address, secret);
    await pipeline([command(event)], 2200);
  } catch {
    // Do not log untrusted request data or upstream errors containing credentials.
    console.warn('STATS_WRITE_FAILED');
  }
}

export async function report(n: number) {
  const now = Date.now();
  const days = daysFor(n, now);
  const results = await pipeline(
    days.map((day) => ['HGETALL', dayKey(day)]),
    6000,
  );
  const rows = results.map((row) => {
    if (!Array.isArray(row) || row.length % 2 !== 0) throw new Error('Stats format');
    const counts: Record<string, number> = Object.create(null);
    for (let i = 0; i < row.length; i += 2) {
      const value = Number(row[i + 1]);
      if (!Number.isSafeInteger(value) || value < 0) throw new Error('Stats number');
      counts[String(row[i])] = value;
    }
    return counts;
  });
  return summarize(days, rows, now);
}
