import dns from 'node:dns';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';

/**
 * Broşür görsellerinin indirilebileceği alan adları. Alt alan adları da kabul
 * edilir (ör. cdn1.bim.com.tr). `BROSUR_IZINLI_HOSTLAR` ortam değişkeniyle
 * (virgülle ayrılmış) genişletilebilir.
 */
export const DEFAULT_ALLOWED_IMAGE_HOSTS = [
  'bim.com.tr',
  'a101.com.tr',
  'sokmarket.com.tr',
  'ceptesok.com',
  'aktuel-urunler.com',
] as const;

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_REDIRECTS = 3;

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

export class ImageTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageTooLargeError';
  }
}

export function getAllowedImageHosts(): string[] {
  const extra = (process.env.BROSUR_IZINLI_HOSTLAR ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...DEFAULT_ALLOWED_IMAGE_HOSTS, ...extra];
}

export function isHostAllowed(hostname: string, allowed = getAllowedImageHosts()): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return allowed.some((a) => host === a || host.endsWith(`.${a}`));
}

/** Özel, loopback, link-local, CGNAT, multicast ve ayrılmış adresleri yakalar. */
export function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    );
  }
  return true;
}

type Resolver = (hostname: string) => Promise<Array<{ address: string }>>;
const defaultResolver: Resolver = (hostname) => lookup(hostname, { all: true, verbatim: true });

/**
 * URL'nin http(s) olduğunu, izinli bir alan adına ait olduğunu ve özel bir IP'ye
 * çözülmediğini doğrular. Geçersizse UnsafeUrlError fırlatır.
 */
export async function assertSafeImageUrl(rawUrl: string, resolver: Resolver = defaultResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new UnsafeUrlError('Geçersiz URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UnsafeUrlError('Yalnızca http(s) adreslerine izin verilir.');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('Kimlik bilgisi içeren URL kabul edilmez.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(hostname)) {
    throw new UnsafeUrlError('IP adresiyle doğrudan erişime izin verilmez.');
  }
  if (!isHostAllowed(hostname)) {
    throw new UnsafeUrlError(`İzin verilmeyen alan adı: ${hostname}`);
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await resolver(hostname);
  } catch {
    throw new UnsafeUrlError(`Alan adı çözümlenemedi: ${hostname}`);
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UnsafeUrlError(`Alan adı özel/iç ağ adresine çözülüyor: ${hostname}`);
  }
  return url;
}

/**
 * DNS rebinding'e karşı: bağlantı anında çözülen IP adresleri de denetlenir.
 * Böylece doğrulama ile bağlantı arasında DNS yanıtı değişse bile iç ağa
 * bağlanılmaz (TOCTOU koruması).
 */
const pinnedAgent = new Agent({
  connect: {
    lookup(hostname, options, callback) {
      dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
        if (err) return callback(err, [] as never);
        const list = addresses as dns.LookupAddress[];
        const bad = list.find((a) => isPrivateAddress(a.address));
        if (bad || list.length === 0) {
          return callback(new UnsafeUrlError(`Bağlantı iç ağ adresine yönlendi: ${hostname}`), [] as never);
        }
        if ((options as { all?: boolean }).all) return callback(null, list as never);
        return callback(null, list[0].address, list[0].family);
      });
    },
  },
});

/**
 * Yönlendirmeleri her adımda yeniden doğrulayarak ve boyut sınırı uygulayarak
 * güvenli biçimde görsel indirir.
 */
export async function safeFetchImage(
  rawUrl: string,
  init: { headers?: Record<string, string>; timeoutMs?: number; maxBytes?: number } = {},
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  const maxBytes = init.maxBytes ?? MAX_IMAGE_BYTES;
  const signal = AbortSignal.timeout(init.timeoutMs ?? 12000);
  let current = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertSafeImageUrl(current);
    const res = await undiciFetch(current, { headers: init.headers, signal, redirect: 'manual', dispatcher: pinnedAgent });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel();
      if (!location) throw new UnsafeUrlError('Yönlendirme hedefi eksik.');
      current = new URL(location, current).toString();
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel();
      const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    const declared = Number(res.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel();
      throw new ImageTooLargeError(`Görsel çok büyük (${declared} bayt, sınır ${maxBytes}).`);
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new ImageTooLargeError(`Görsel ${maxBytes} bayt sınırını aştı.`);
        }
        chunks.push(value);
      }
    }

    return {
      buffer: Buffer.concat(chunks),
      contentType: res.headers.get('content-type') ?? '',
      finalUrl: current,
    };
  }

  throw new UnsafeUrlError('Çok fazla yönlendirme.');
}
