import { waitUntil } from '@vercel/functions';
import { record } from '../src/stats/store.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beginRequest, clientKey, runRequest } from '../src/mcp/httpGuard.ts';

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const address = clientKey(req);
  const client = beginRequest(req, res, address);
  if (!client) return;
  const start = performance.now();
  await runRequest(req, res, client, (body, reply) => {
    waitUntil(record(body, reply, performance.now() - start, req.headers['user-agent'] || '', address));
  });
}
