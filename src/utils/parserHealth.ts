/**
 * Regex tabanlı HTML ayrıştırıcıları, hedef site tasarımı değiştiğinde sessizce
 * boş sonuç döndürebilir. Bu yardımcı, büyük bir sayfadan hiç kayıt
 * çıkarılamadığında stderr'e uyarı yazar (stdout MCP stdio protokolüne ayrıldığı
 * için console.warn kullanılır) ve son uyarıları sağlık kontrolü için tutar.
 */
const NO_RESULT_MARKERS = [/sonuç bulunamadı/i, /ürün bulunamadı/i, /aradığınız kriterlere uygun/i];
const MIN_SUSPICIOUS_HTML_BYTES = 20_000;
const MAX_RECENT = 20;

export interface ParserWarning {
  source: string;
  url?: string;
  htmlBytes: number;
  at: string;
}

const recent: ParserWarning[] = [];

export function checkParserOutput(source: string, html: string, itemCount: number, url?: string): boolean {
  if (itemCount > 0) return false;
  if (html.length < MIN_SUSPICIOUS_HTML_BYTES) return false;
  if (NO_RESULT_MARKERS.some((re) => re.test(html))) return false;

  const warning: ParserWarning = { source, url, htmlBytes: html.length, at: new Date().toISOString() };
  recent.unshift(warning);
  recent.length = Math.min(recent.length, MAX_RECENT);
  console.warn(
    `[parser-uyari] ${source}: ${html.length} baytlık sayfadan 0 kayıt çıkarıldı. ` +
      'Hedef sitenin HTML yapısı değişmiş olabilir.' +
      (url ? ` URL: ${url}` : ''),
  );
  return true;
}

export function getRecentParserWarnings(): ParserWarning[] {
  return [...recent];
}
