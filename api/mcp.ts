import type { IncomingMessage, ServerResponse } from 'node:http';
import { beginRequest, clientKey, runRequest } from '../src/mcp/httpGuard.ts';

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const client = beginRequest(req, res, clientKey(req));
  if (client) await runRequest(req, res, client);
}
