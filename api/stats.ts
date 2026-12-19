import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { report } from '../src/stats/store.ts';

const cookie = '__Host-akm_stats';
const lifetime = 8 * 3600;

function same(value: unknown, expected: string) {
  if (typeof value !== 'string' || value.length > 256) return false;
  const a = Buffer.from(value),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
function sign(expiry: number, key: string) {
  return (
    expiry +
    '.' +
    createHmac('sha256', key)
      .update('stats:v1:' + expiry)
      .digest('base64url')
  );
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const nonce = randomBytes(18).toString('base64');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; " +
      "form-action 'none'; connect-src 'self'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-" +
      nonce +
      "'",
  );
  if (req.method === 'GET') {
    const html = readFileSync('src/stats/dashboard.html', 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html.replace('STATS_NONCE', nonce));
  }

  const send = (status: number, data: unknown = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return send(405);
  }
  if (
    !req.headers.host ||
    req.headers.origin !== 'https://' + req.headers.host ||
    req.headers['content-type']?.split(';')[0].trim() !== 'application/json'
  )
    return send(403);
  if (Number(req.headers['content-length']) > 1024) return send(413);
  let raw: unknown;
  try {
    raw = req.body;
    if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
    if (typeof raw === 'string') {
      if (Buffer.byteLength(raw) > 1024) return send(413);
      raw = JSON.parse(raw);
    }
  } catch {
    return send(400);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return send(400);
  const body = raw as { action?: unknown; key?: unknown; days?: unknown };
  if (body.action !== 'login' && body.action !== 'report' && body.action !== 'logout') return send(400);
  const setCookie = (value: string, seconds: number) =>
    res.setHeader(
      'Set-Cookie',
      cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds,
    );
  if (body.action === 'logout') {
    setCookie('', 0);
    return send(200);
  }
  const key = process.env.STATS_ADMIN_KEY;
  if (!key || key.length < 32 || process.env.VERCEL_ENV !== 'production') return send(503);
  if (body.action === 'login') {
    if (!same(body.key, key)) return send(401);
    setCookie(sign(Date.now() + lifetime * 1000, key), lifetime);
    return send(200);
  }
  const session = req.headers.cookie
    ?.split(/;\s*/)
    .find((x) => x.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  const expiry = Number(session?.split('.')[0]);
  if (!(expiry > Date.now()) || !same(session, sign(expiry, key))) return send(401);
  if (body.days !== 1 && body.days !== 7 && body.days !== 30) return send(400);
  try {
    return send(200, await report(body.days));
  } catch {
    return send(503);
  }
}
