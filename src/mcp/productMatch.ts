import { normalizeTr } from '../utils/aktuelSearch.ts';

const words = (text: string) => normalizeTr(text.replace(/(\d)\+/g, '$1 plus ')).replace(/[^a-z0-9]+/g, ' ').trim();
const desktop = /\b(?:oem|oempackage|hazir (?:sistem\w*|pc|bilgisayar\w*)|masaustu (?:oyun |oyuncu |gaming )?(?:pc|bilgisayar\w*)|(?:oyun|oyuncu|gaming|toplama) (?:pc|bilgisayar\w*|sistem\w*)|pc toplama|sistem tavsiyesi|bilgisayar kasasi dahil)\b/;
const computer = /\b(?:notebook|laptop|dizustu|masaustu|all in one|mini pc|tasinabilir bilgisayar\w*)\b/;
const cpu = /\b(?:ryzen\s*[3579]\s*\d{4}\w*|i[3579]\s*\d{4,5}\w*|(?:core )?ultra [3579] \d{3}\w*)\b/;
const disk = /\b(?:ssd|nvme|hdd)\b/;
const memory = /\b(?:ddr[345]|ram)\b/;
const graphics = /\b(rx|rtx|gtx)\s*(\d{3,4})\s*(xtx|xt|gre|ti\s*super|ti|super)?\b/;
const accessoryPatterns = [
  /\b(?:yedek parca\w*|temizleme seti|bilek askisi|canta\w*|flex kablo\w*|skatez?|kulak(?:lik)? uc\w*|tuslari|yedek hazne\w*|yedek baslik\w*|yedek filtre\w*)\b/,
  /\b(?:oyun kolu|dualsense|joy con|controller)\b/,
  /\b(?:oyunu|oyunlari|oyun diski)\b/,
  /\b(?:kilif\w*|kapak\w*|case)\b/, /\b(?:ekran koruyucu\w*|koruyucu cam\w*|kirilmaz cam\w*)\b/,
  /\b(?:standi|stand|tutucu\w*|destek aparati|braket\w*|dikey montaj)\b/,
  /\b(?:islemci sogutucu\w*|ekran karti fani|yedek parca|yedek pil|yedek batarya|yedek fan|fan seti|su blogu|waterblock|termal ped)\b/,
  /\b(?:sarj aleti|sarj cihazi|sarj kablosu|adaptoru|donusturucu\w*)\b/,
  /\b(?:mouse pad|mousepad|kulaklik pedi|kulaklik sungeri|kulaklik ucu|klavye tusu|tus takimi)\b/,
];
const phone = /\b(iphone\s*\d{1,2}[e]?|galaxy\s*[as]\d+)\s*(pro max|pro|plus|mini|ultra|fe|edge)?\b/;
function phoneModel(text: string) {
  const match = text.match(phone);
  return match && match[0].trim().replace(/\s/g, '');
}

const categories = [
  { query: /\b(?:ekran kart\w*|gpu|goruntu kart\w*)\b/, paths: ['ekran-karti'] },
  { query: /\b(?:islemci|cpu)\b/, paths: ['islemci'] },
  { query: /\b(?:anakart|motherboard)\b/, paths: ['anakart'] },
  { query: /\b(?:monitor|monitoru)\b/, paths: ['monitor'] },
  { query: /\b(?:ssd)\b/, paths: ['ssd', 'tasinabilir-ssd'] },
  { query: /\b(?:ram|bellek)\b/, paths: ['ram', 'bellek'] },
  { query: /\b(?:cep telefonu|iphone\s*\d+|galaxy [sa]\d+)\b/, paths: ['cep-telefonu'] },
  { query: /\bairpods\b/, paths: ['bluetooth-kulaklik', 'kulaklik'] },
  { query: /\b(?:ps\s*5|playstation 5)\b/, paths: ['ps5', 'oyun-konsolu'] },
  { query: /\bnintendo switch\b/, paths: ['nintendo-switch', 'oyun-konsolu'] },
  { query: /\b(?:mouse|fare)\b/, paths: ['mouse', 'fare'] },
  { query: /\bcay makinesi\b/, paths: ['cay-makinesi'] },
];

function gpuModel(text: string) {
  const match = text.match(graphics);
  return match && (match[1] + match[2] + (match[3] ?? '').replace(/\s/g, ''));
}

function skuToken(query: string) {
  return normalizeTr(query).split(/\s+/).find(t =>
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t) && /[a-z]/.test(t) && /\d/.test(t) &&
    ((t.length >= 8 && t.includes('-')) || (t.length >= 7 && /[a-z]\d+[a-z]+\d+[a-z]/.test(t))));
}

function hasToken(text: string, token: string) {
  const parts = text.split(' ');
  const needle = token.replace(/-/g, '');
  return parts.some((_, i) => {
    let candidate = '';
    for (let j = i; j < parts.length && candidate.length < needle.length; j++) candidate += parts[j];
    return candidate === needle;
  });
}

function cpuModel(text: string) {
  return text.match(/\b(?:i[3579]\s*|ryzen\s*[3579]\s*)(\d{4,5}[a-z0-9]*)\b/)?.[1]
    ?? text.match(/\b(?:core )?ultra [3579] (\d{3}\w*)\b/)?.[1]
    ?? text.match(/\b\d{4,5}(?:x3d|x|kf|f|k)\b/)?.[0];
}

function capacity(text: string, storage = false) {
  if (storage) {
    const sizes = [...text.matchAll(/\b(\d+)\s*(gb|tb)\b/g)];
    return sizes.sort((a, b) => Number(b[1]) * (b[2] === 'tb' ? 1024 : 1)
      - Number(a[1]) * (a[2] === 'tb' ? 1024 : 1))[0]?.[0].replace(/\s/g, '');
  }
  return text.match(/\b(\d+)\s*(gb|tb)\b/)?.[0].replace(/\s/g, '');
}

export function createProductMatcher(query: string) {
  const q = words(query);
  const gpu = gpuModel(q);
  const processor = !gpu && cpuModel(q);
  const handset = phoneModel(q);
  const shortCode = !gpu && !processor && !handset && !/\b(?:ps5|playstation 5)\b/.test(q) &&
    q.match(/\b(?!ddr|gddr|wifi|ps5\b|am[45]\b)[a-z]{1,5}\d{2,5}[a-z]{0,3}\b/)?.[0];
  const drive = q.match(/\b\d{3,4} (?:pro|evo(?: plus)?)\b/)?.[0];
  const airpods = q.match(/\bairpods (?:pro )?\d+\b/)?.[0];
  const consoleModel = q.match(/\b(?:nintendo switch 2|ps5|playstation 5)\b/)?.[0];
  const gpuBrand = gpu && q.match(/\b(?:xfx|asus|msi|gigabyte|sapphire|asrock|powercolor|zotac|palit|pny)\b/)?.[0];
  const sku = skuToken(query);
  const size = capacity(q, !!handset);
  const accessory = accessoryPatterns.find(re => re.test(q));
  const component = /\b(?:ssd|ram|bellek|islemci|ekran karti|anakart|klavye|mouse|sogutucu|batarya)\b/;
  const wantsSystem = !accessory && (desktop.test(q) || (computer.test(q) && !component.test(q)) ||
    /\b(?:sistem|pc)$/.test(q) && !/\b(?:kasa|fani|kablosu)\b/.test(q));
  const isCpu = Boolean(processor || cpu.test(q));
  const category = accessory || wantsSystem ? undefined :
    (categories.find(c => c.query.test(q)) ?? (gpu ? categories[0] : isCpu ? categories[1] : undefined));

  function matches(title: string, url = '', seller = false) {
    const t = words(title);
    const path = url.match(/^https?:\/\/[^/]+\/([^/?]+)/)?.[1];
    const knownCategory = path && path !== 'arama' && path !== 'urun';
    const actualGpu = gpuModel(t);
    const system = desktop.test(t) || (cpu.test(t) && (!!actualGpu || disk.test(t) ||
        (memory.test(t) && /\b\d+\s*gb\b/.test(t))))
      || (!!actualGpu && disk.test(t) && memory.test(t));
    if (!wantsSystem && system) return false;
    if (!accessory && !wantsSystem) {
      if (/\b(?:ile uyumlu|icin (?:koruma|tasima|yedek)|koruma kilifi)\b/.test(t) && !/\b(?:uyumlu|icin)\b/.test(q)) return false;
      if (path && /(?:-aksesuar\w*|-yedek-parca\w*|-oyunlari|-kilifi|-koruyucu\w*)$/.test(path)) return false;
      if (/\b(?:bundle|bos kutu|sadece kutu|yedek parca\w*)\b/.test(t) && !/\b(?:bundle|kutu)\b/.test(q)) return false;
      if (!seller && shortCode && !hasToken(t, shortCode)) return false;
      if (!seller && drive && t.match(/\b\d{3,4} (?:pro|evo(?: plus)?)\b/)?.[0] !== drive) return false;
      if (!seller && airpods && t.match(/\bairpods (?:pro )?\d+\b/)?.[0] !== airpods) return false;
      if (!seller && airpods && !/^(?:apple )?airpods\b/.test(t)) return false;
      if (consoleModel && !seller) {
        if (!t.replace(/\bplaystation 5\b/g, 'ps5').includes(consoleModel.replace('playstation 5', 'ps5'))) return false;
        if (/\+/.test(title) && !query.includes('+')) return false;
        if (!knownCategory && !/\boyun konsol\w*\b/.test(t)) return false;
        for (const term of ['slim', 'digital', 'pro']) {
          if (q.split(' ').includes(term) && !t.split(' ').includes(term)) return false;
        }
      }
      if (!seller && gpuBrand && !hasToken(t, gpuBrand)) return false;
      if (!seller && /\bg\d{3} hero\b/.test(q) && (!/\bhero\b/.test(t) || /\b(?:g\d{3} x|lightspeed|kablosuz)\b/.test(t))) return false;
      if (!seller && /\b[abxz]\d{3}m?\b/.test(q) &&
          q.match(/\b[abxz]\d{3}m?\b/)?.[0] !== t.match(/\b[abxz]\d{3}m?\b/)?.[0]) return false;
      if (/\b(?:icin|uyumlu)\b/.test(t) &&
          /\b(?:filtre\w*|batarya\w*|baslik\w*|aparat\w*|pedi|yedek|kablo\w*|kilif\w*)\b/.test(t) &&
          !/\b(?:filtre\w*|batarya\w*|baslik\w*|aparat\w*|pedi|yedek|kablo\w*|kilif\w*)\b/.test(q)) return false;
    }
    if (wantsSystem && !seller && !system && !computer.test(t)) return false;
    if (accessory && !seller && !accessory.test(t)) return false;
    if (!accessory && accessoryPatterns.some(re => re.test(t) && !re.test(q))) return false;
    if (category && knownCategory && !category.paths.includes(path)) return false;
    if (!accessory && !wantsSystem && (category || sku || shortCode) && computer.test(t) &&
        !/\b(?:ram|ssd|bellek|nvme)\b/.test(q) && !(isCpu && /\bmasaustu (?:islemci\w*|cpu)\b/.test(t))) return false;
    if (!accessory && !wantsSystem) {
      if (handset && (!seller || phoneModel(t)) && phoneModel(t) !== handset) return false;
      if (handset && /\b(?:flash bellek|otg|uyumlu|icin|yedek ekran|ekran cami)\b/.test(t)) return false;
      if ((isCpu || gpu) && /\b(?:anakart\w*|motherboard|bundle|yukseltme kiti)\b/.test(t) &&
          !/\b(?:anakart\w*|motherboard|bundle|yukseltme kiti)\b/.test(q)) return false;
    }
    if (handset && accessory && !seller && phoneModel(t) !== handset) return false;
    if (gpu && (actualGpu || !seller) && actualGpu !== gpu) return false;
    if (!accessory && !wantsSystem && /\b(?:icin|uyumlu)\b/.test(t) &&
        /\b(?:sogutucu\w*|fan\w*|kablo\w*|batarya\w*|aski aparati|koruyucu\w*)\b/.test(t) &&
        !/\b(?:sogutucu\w*|fan\w*|kablo\w*|batarya\w*|koruyucu\w*)\b/.test(q)) return false;
    if (processor) {
      const actual = cpuModel(t);
      if (actual ? actual !== processor : !seller && !hasToken(t, processor)) return false;
    }
    if (sku && !seller && !hasToken(t, sku)) return false;
    const actualSize = size && capacity(t, !!handset);
    if (size && !wantsSystem && (actualSize || !seller) && actualSize !== size) return false;
    if (!accessory && !wantsSystem && (gpu || category === categories[0])) {
      if (/\b(?:riser|sogutucusu|fanlari|fani|fan|arka plaka|backplate|tamir|kablo|bos kutu)\b/.test(t) &&
          !/\b(?:dual|triple|uclu|cift|uc|iki|\d) fan\b/.test(t)) return false;
      if (!seller && !knownCategory && !/\b(?:gddr\d\w*|ekran kart\w*|goruntu kart\w*|gpu|graphics card|\d+gb)\b/.test(t)) return false;
    }
    return true;
  }
  return { matches, hasModel: Boolean(sku || gpu || processor || handset || shortCode || drive || airpods || consoleModel) };
}
