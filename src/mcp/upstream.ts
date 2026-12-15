import { AsyncLocalStorage } from 'node:async_hooks';
import { AkakceError } from './akakceErrors.ts';

const mb = 1024 * 1024;
let available = 240;
let resetAt = 0;
const budgets = new AsyncLocalStorage<{ calls: number; bytes: number; signal: AbortSignal }>();

export function withRequestBudget<T>(run: () => Promise<T>) {
  return budgets.run({ calls: 40, bytes: 32 * mb, signal: AbortSignal.timeout(45000) }, run);
}

export async function upstreamFetch(url: URL, options: RequestInit) {
  const budget = budgets.getStore();
  if (budget) {
    if (Date.now() >= resetAt) {
      resetAt = Date.now() + 60_000;
      available = 240;
    }
    if (budget.calls <= 0 || available <= 0) throw new AkakceError('RATE_LIMITED', 'Dış istek sınırı aşıldı.');
    budget.calls--;
    available--;
  }
  const signal = budget && options.signal ? AbortSignal.any([options.signal, budget.signal])
    : budget?.signal ?? options.signal;
  signal?.throwIfAborted();
  return fetch(url, { ...options, signal, redirect: 'manual' });
}

// Count bytes as delivered by fetch, including responses without a length header.
export async function readText(response: Response) {
  const budget = budgets.getStore();
  const reader = response.body?.getReader();
  if (!reader) return '';
  let left = 6 * mb;
  let text = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      left -= value.byteLength;
      if (budget) budget.bytes -= value.byteLength;
      if (left < 0 || (budget && budget.bytes < 0)) {
        await reader.cancel();
        throw new AkakceError('UPSTREAM_HTTP_ERROR', 'Kaynak yanıtı boyut sınırını aştı.');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
