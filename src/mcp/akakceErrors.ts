/** Hatalar işlemi durdurur. Uyarılar kullanılabilir verinin sınırlarını bildirir. */
export type AkakceErrorCode =
  | 'INVALID_ARGUMENT' | 'UNKNOWN_TOOL' | 'PRODUCT_NOT_FOUND' | 'PRODUCT_MISMATCH'
  | 'RATE_LIMITED' | 'UPSTREAM_HTTP_ERROR' | 'UPSTREAM_BLOCKED'
  | 'UPSTREAM_TIMEOUT' | 'NETWORK_ERROR' | 'PARSE_ERROR' | 'INTERNAL_ERROR';

export type AkakceWarningCode =
  | 'OFFER_COUNT_MISMATCH' | 'NO_OFFERS' | 'PARTIAL_OFFERS' | 'OFFER_EXPANSION_FAILED' | 'PRICE_MISMATCH'
  | 'MARKET_PRICE_ONLY' | 'MODEL_NOT_FOUND' | 'PARTIAL_SEARCH' | 'MARKET_PARSE_ERROR';

export class AkakceError extends Error {
  constructor(readonly code: AkakceErrorCode, message: string, readonly status?: number) {
    super(message);
  }
}

export function upstreamError(status: number) {
  const code = status === 429 ? 'RATE_LIMITED' : status === 403 ? 'UPSTREAM_BLOCKED'
    : status === 404 ? 'PRODUCT_NOT_FOUND' : 'UPSTREAM_HTTP_ERROR';
  return new AkakceError(code, `Akakçe HTTP ${status} döndürdü.`, status);
}

export function classifyError(error: unknown): AkakceErrorCode {
  if (error instanceof AkakceError) return error.code;
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) return 'UPSTREAM_TIMEOUT';
  if (error instanceof SyntaxError) return 'PARSE_ERROR';
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) return 'NETWORK_ERROR';
  return 'INTERNAL_ERROR';
}
