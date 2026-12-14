import type { IncomingMessage, ServerResponse } from 'node:http';
import { dispatch } from '../src/mcp/dispatch.ts';

function send(res: ServerResponse, status: number, data: object) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.headers.origin) {
    const expectedOrigin = `https://${req.headers.host}`;
    if (req.headers.origin !== expectedOrigin) {
      send(res, 403, { error: 'Origin not allowed' });
      return;
    }
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.writeHead(405).end();
    return;
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }

  const { status, data } = await dispatch(body, req.headers['mcp-protocol-version']);
  if (data) send(res, status, data);
  else res.writeHead(status).end();
}
