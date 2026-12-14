import { normalizeTr } from '../utils/aktuelSearch.ts';

const words = (text: string) => normalizeTr(text).replace(/[^a-z0-9]+/g, ' ').trim();
const desktop = /\b(?:oem|oempackage|hazir (?:sistem\w*|pc|bilgisayar\w*)|masaustu (?:oyun |oyuncu |gaming )?(?:pc|bilgisayar\w*)|(?:oyun|oyuncu|gaming|toplama) (?:pc|bilgisayar\w*|sistem\w*)|pc toplama|sistem tavsiyesi|bilgisayar kasasi dahil)\b/;
const computer = /\b(?:notebook|laptop|dizustu|masaustu|all in one|mini pc|tasinabilir bilgisayar\w*)\b/;
const cpu = /\b(?:ryzen\s*[3579]\s*\d{4}\w*|i[3579]\s*\d{4,5}\w*|(?:core )?ultra [3579] \d{3}\w*)\b/;
const disk = /\b(?:ssd|nvme|hdd)\b/;
const memory = /\b(?:ddr[345]|ram)\b/;
const graphics = /\b(rx|rtx|gtx)\s*(\d{3,4})\s*(xtx|xt|gre|ti\s*super|ti|super)?\b/;
const accessoryPatterns = [
  /\b(?:kilif\w*|kapak\w*|case)\b/, /\b(?:ekran koruyucu\w*|koruyucu cam\w*|kirilmaz cam\w*)\b/,
  /\b(?:standi|stand|tutucu\w*|destek aparati|braket\w*|dikey montaj)\b/,
  /\b(?:islemci sogutucu\w*|ekran karti fani|yedek parca|yedek pil|yedek batarya|yedek fan|fan seti|su blogu|waterblock|termal ped)\b/,
  /\b(?:sarj aleti|sarj cihazi|sarj kablosu|adaptoru|donusturucu\w*)\b/,
  /\b(?:mouse pad|mousepad|kulaklik pedi|kulaklik sungeri|kulaklik ucu|klavye tusu|tus takimi)\b/,
];
const phone = /\b(iphone\s*\d{1,2}[e]?|galaxy\s*[as]\d+)\s*(pro max|pro|plus|mini|ultra|fe)?\b/;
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

function capacity(text: string) {
  return text.match(/\b(\d+)\s*(gb|tb)\b/)?.[0].replace(/\s/g, '');
}

export function createProductMatcher(query: string) {
  const q = words(query);
  const gpu = gpuModel(q);
  const processor = !gpu && q.match(/\b\d{4}(?:x3d|x|g|f|kf|k)\b/)?.[0];
  const sku = skuToken(query);
  const handset = phoneModel(q);
  const size = capacity(q);
  const accessory = accessoryPatterns.find(re => re.test(q));
  const wantsSystem = !accessory && (desktop.test(q) || computer.test(q) ||
    /\b(?:sistem|pc)$/.test(q) && !/\b(?:kasa|fani|kablosu)\b/.test(q));
  const isCpu = Boolean(processor || cpu.test(q));
  const category = accessory || wantsSystem ? undefined :
    (categories.find(c => c.query.test(q)) ?? (gpu ? categories[0] : isCpu ? categories[1] : undefined));

  function matches(title: string, url = '', seller = false) {
    const t = words(title);
    const path = url.match(/^https?:\/\/[^/]+\/([^/?]+)/)?.[1];
    const knownCategory = path && path !== 'arama' && path !== 'urun';
    const actualGpu = gpuModel(t);
    const system = desktop.test(t) || (cpu.test(t) && (!!actualGpu || disk.test(t) || memory.test(t)))
      || (!!actualGpu && disk.test(t) && memory.test(t));
    if (!wantsSystem && system) return false;
    if (wantsSystem && !seller && !system && !computer.test(t)) return false;
    if (accessory && !seller && !accessory.test(t)) return false;
    if (!accessory && accessoryPatterns.some(re => re.test(t) && !re.test(q))) return false;
    if (category && knownCategory && !category.paths.includes(path)) return false;
    if (!wantsSystem && !accessory && (category || sku) && computer.test(t) && !/\b(?:ram|ssd)\b/.test(q)) return false;
    if (!accessory && !wantsSystem) {
      if (handset && !seller && phoneModel(t) !== handset) return false;
      if (handset && /\b(?:flash bellek|otg|uyumlu|icin|yedek ekran|ekran cami)\b/.test(t)) return false;
      if ((isCpu || gpu) && /\b(?:anakart\w*|motherboard|bundle|yukseltme kiti)\b/.test(t) &&
          !/\b(?:anakart\w*|motherboard|bundle|yukseltme kiti)\b/.test(q)) return false;
    }
    if (gpu && (actualGpu || !seller) && actualGpu !== gpu) return false;
    if (!accessory && !wantsSystem && /\b(?:icin|uyumlu)\b/.test(t) &&
        /\b(?:sogutucu\w*|fan\w*|kablo\w*|batarya\w*|aski aparati|koruyucu\w*)\b/.test(t) &&
        !/\b(?:sogutucu\w*|fan\w*|kablo\w*|batarya\w*|koruyucu\w*)\b/.test(q)) return false;
    if (processor && !seller && !hasToken(t, processor)) return false;
    if (sku && !seller && !hasToken(t, sku)) return false;
    if (size && !wantsSystem && (capacity(t) || !seller) && capacity(t) !== size) return false;
    if (!accessory && !wantsSystem && (gpu || category === categories[0])) {
      if (/\b(?:riser|sogutucusu|fanlari|fani|fan|arka plaka|backplate|tamir|kablo|bos kutu)\b/.test(t) &&
          !/\b(?:dual|triple|uclu|cift|uc|iki|\d) fan\b/.test(t)) return false;
      if (!seller && !knownCategory && !/\b(?:gddr\d\w*|ekran kart\w*|goruntu kart\w*|gpu|graphics card|\d+gb)\b/.test(t)) return false;
    }
    return true;
  }
  return { matches, hasModel: Boolean(sku || gpu || processor || handset) };
}
