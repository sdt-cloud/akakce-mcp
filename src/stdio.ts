import readline from 'node:readline';
import { dispatch } from './mcp/dispatch.ts';

function writeResponse(response: object) {
  process.stdout.write(JSON.stringify(response) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let body: unknown;
  try {
    body = JSON.parse(line);
  } catch {
    writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  void dispatch(body).then(({ data }) => { if (data) writeResponse(data); });
});

// Let Node flush pending responses before exiting on EOF.
console.error('Akakçe MCP stdio sunucusu dinliyor');
