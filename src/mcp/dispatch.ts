import { executeMcpTool, listMcpResources, listMcpTools, readMcpResource } from './tools.ts';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Keep HTTP and newline-delimited stdio requests on the same validation path.
export async function dispatch(body: unknown, protocol?: string | string[]) {
  const rawId = object(body) ? body.id : undefined;
  const id = typeof rawId === 'string' || (typeof rawId === 'number' && Number.isSafeInteger(rawId)) ? rawId : null;
  const fail = (code: number, message: string, status = 200) =>
    ({ status, data: { jsonrpc: '2.0', id, error: { code, message } } });
  const reply = (result: object) => ({ status: 200, data: { jsonrpc: '2.0', id, result } });

  if (!object(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string' ||
      !body.method.trim() || (id === null && rawId !== undefined)) {
    return fail(-32600, 'Invalid Request', 400);
  }
  if (protocol !== undefined && (typeof protocol !== 'string' || !versions.includes(protocol))) {
    return fail(-32600, 'Unsupported MCP protocol version', 400);
  }
  if (id === null) return { status: 202, data: null };
  const params = body.params === undefined ? {} : body.params;
  if (!object(params)) return fail(-32602, 'Invalid params');
  try {
    switch (body.method) {
      case 'initialize': {
        const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        return reply({
          protocolVersion: versions.includes(requested) ? requested : versions[0],
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
          serverInfo: { name: 'akakce-mcp', version: '1.0.0' },
        });
      }
      case 'ping': return reply({});
      case 'tools/list': return reply({ tools: listMcpTools() });
      case 'tools/call': {
        if (typeof params.name !== 'string' || !params.name.trim()) return fail(-32602, 'Tool name is required');
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!object(args)) return fail(-32602, 'Tool arguments must be an object');
        return reply(await executeMcpTool(params.name, args));
      }
      case 'resources/list': return reply({ resources: listMcpResources() });
      case 'resources/read':
        if (typeof params.uri !== 'string' || !params.uri.trim()) return fail(-32602, 'Resource URI is required');
        if (!listMcpResources().some(r => r.uri === params.uri)) return fail(-32002, 'Resource not found');
        return reply(await readMcpResource(params.uri));
      default: return fail(-32601, 'Method not found');
    }
  } catch {
    return fail(-32603, 'Internal error');
  }
}
