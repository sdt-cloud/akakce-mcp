import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProductMatcher } from '../src/mcp/productMatch.ts';

// Each case needs both a positive control and near-miss negatives.
const cases: [string, string, ...string[]][] = [
  ['RX9060XT', 'Gigabyte RX 9060 XT Gaming OC 16 GB Ekran Kartı',
    'RX 9060 XT 16GB OEM', 'Ryzen 5 7500F RX 9060 XT 8 GB', 'RX9060XT 16GB ekran kartı fanı'],
  ['RX 9060 XT 16 GB', 'Asus Radeon RX9060XT 16GB', 'RX9060XT 8GB', 'RX9060 XTX 16 GB GDDR6'],
  ['RX 9070', 'Sapphire RX 9070 GDDR6', 'RX 9070 GRE 12 GB', 'RX 9070 XT 16 GB'],
  ['RTX 5070 Ti', 'MSI RTX5070Ti 16GB', 'RTX 5070 16GB', 'RTX 5070 Ti Super 16GB'],
  ['RTX 4070 Ti Super', 'Palit RTX4070 Ti Super GDDR6X', 'RTX4070 Super 12GB', 'RTX 4070 Ti 12 GB'],
  ['XFX RX9060XT', 'XFX Swift RX9060XT 8GB', 'Asus RX9060XT 8GB', 'XFX RX9060XT 8GB boş kutu'],
  ['RX-96TSW16BQ', 'XFX RX-96TSW16BQ 16G', 'XFX RX-96TSW16BW', 'XFX RX-96TSW16BQ-A OEM Paket'],
  ['Ryzen 7 9850X3D', 'AMD Ryzen 7 9850X3D Masaüstü İşlemci 96MB AM5 DDR5 Kutulu',
    'Ryzen 7 9800X3D', 'Ryzen 7 9850X3D / 32 GB DDR5', 'Ryzen 7 9850X3D B850 Anakart'],
  ['i5-12400F', 'Intel Core i5 12400F İşlemci', 'Intel i5 12400', 'Intel i5 14400F', 'i5 12400F 1TB SSD'],
  ['Ryzen 5 7600', 'AMD Ryzen 5 7600 Tray', 'Ryzen 5 7600X', 'Ryzen 5 7600X3D'],
  ['Core Ultra 7 265K', 'Intel Core Ultra 7 265K İşlemci', 'Intel Core Ultra 7 265KF'],
  ['iPhone 16 128 GB', 'Apple iPhone 16 128 GB Beyaz', 'iPhone 16 Pro 128 GB',
    'iPhone 16 128 GB için kılıf', 'iPhone 16e 128GB', 'iPhone 16 Plus 128 GB', 'iPhone 16 256GB'],
  ['iPhone 16 Pro Max', 'Apple iPhone 16 Pro Max 256 GB', 'iPhone 16 Pro 256GB', 'iPhone 16 Pro Max şarj aleti'],
  ['Galaxy S25 256 GB', 'Samsung Galaxy S25 12 GB RAM 256GB', 'Galaxy S25 Edge 256 GB',
    'Galaxy S25+ 256 GB', 'Galaxy S25 Ultra 256GB', 'Galaxy S25 FE 256GB'],
  ['Samsung Galaxy S25+', 'Samsung Galaxy S25 Plus 256 GB', 'Galaxy S25 256 GB'],
  ['Samsung Galaxy A34', 'Samsung Galaxy A34 5G 128GB', 'Galaxy A34 ekran koruyucu', 'Galaxy A35'],
  ['Hawk HK255', 'Hawk Gaming HK255 Gri-Yeşil RGB', 'Hawk HK256', 'Hawk HK255 tuş takımı'],
  ['Logitech G502 Hero', 'Logitech G502 910-005471 Hero Kablolu Oyuncu Mouse',
    'Logitech G502 X Plus Lightspeed Hero', 'Logitech G502 Hero Mouse Skate', 'Logitech G502 Hero Flex Kablosu',
    'Logitech G502 Hero Kablosuz', 'Logitech G503 Hero'],
  ['AOC Q27G4XF', 'AOC Q27G4XF 180 Hz Monitör', 'AOC Q27G4X', 'AOC Q27G4XF koruyucu cam'],
  ['TP-Link RE305', 'TP-Link RE305 AC1200', 'TP-Link RE315', 'TP Link RE305 adaptörü'],
  ['Samsung 990 Pro 1 TB', 'Samsung 1TB 990 PRO NVMe M.2 SSD', 'Samsung 990 EVO 1 TB', 'Samsung 990 Pro 2TB'],
  ['Asus B850 Max Gaming WiFi', 'Asus B850 Max Gaming Wi-Fi AM5 DDR5 ATX Anakart',
    'Asus B850M Max Gaming WiFi AMD B850 AM5', 'Asus B650 Max Gaming WiFi'],
  ['AirPods Pro 3', 'Apple AirPods Pro 3. Nesil', 'AirPods Pro 2. Nesil',
    'AirPods Pro 3. Nesil ve Kırmızı Bilek Askısı', 'AirPods Pro 3 için kulak uçları', 'AirPods Pro 3 için Kulaklık Uçları', 'AirPods Pro 3 ile Uyumlu Armor Serisi', 'AirPods 3. Nesil'],
  ['Nintendo Switch 2', 'Nintendo Switch 2 Oyun Konsolu', 'Nintendo Switch 2 + Oyun Bundle Oyun Konsolu',
    'Nintendo Switch 2 Pro Controller', 'Konsol İstasyonu Nintendo Switch 2 Çantası', 'Futbol 26 Nintendo Switch 2', 'Nintendo Switch OLED Oyun Konsolu'],
  ['PS5 Slim Digital', 'PS5 Slim Digital 825GB Oyun Konsolu', 'PS5 Slim Digital 1TB Oyun Konsolu + DualSense Kol',
    'PS5 Slim Diskli Oyun Konsolu', 'PS5 Slim Digital Bundle Oyun Konsolu'],
  ['Dyson V15', 'Dyson V15 Detect Absolute', 'Dyson V12', 'Dyson V15 uyumlu filtre', 'Dyson V15 yedek başlık'],
  ['iPhone 16 kılıf', 'iPhone 16 şeffaf kılıf', 'Apple iPhone 16 128 GB', 'iPhone 16 Pro kılıf'],
  ['RX 9060 XT hazır sistem', 'Ryzen 5 7500F RX9060XT DDR5 Hazır Sistem', 'RX 9060 XT Ekran Kartı'],
  ['Laptop SSD 1TB', 'Laptop SSD 1TB NVMe', 'Laptop i7 12650H 1 TB SSD 16 GB RAM'],
  ['Masaüstü RAM 16GB', 'Masaüstü 16 GB DDR5 RAM', 'Masaüstü oyun bilgisayarı 16GB RAM'],
];

for (const [query, good, ...bad] of cases) {
  test('Katalog ayrımı – ' + query, () => {
    const { matches } = createProductMatcher(query);
    assert.ok(matches(good), good);
    for (const title of bad) assert.equal(matches(title), false, title);
  });
}

test('Kategori farklıysa başlıktaki aynı model kodu yeterli olmaz', () => {
  for (const [query, path] of [['çay makinesi', 'yedek-parca'], ['AirPods Pro 3', 'kulaklik-aksesuari'],
    ['Nintendo Switch 2', 'nintendo-oyunlari'], ['G502', 'mouse-aksesuari'], ['RTX 5070', 'dizustu-bilgisayar']]) {
    assert.equal(createProductMatcher(query).matches(query, 'https://www.akakce.com/' + path + '/test,1.html'), false);
  }
});
test('Satıcı başlığında açık model uyuşmazlığı', () => {
  for (const [query, title] of [['iPhone 16', 'iPhone 16 Pro'], ['Ryzen 7 7800X3D', 'Ryzen 7 9800X3D'],
    ['RX9060XT', 'RX9070XT'], ['RX9060XT 16GB', 'RX9060XT 8GB']]) {
    assert.equal(createProductMatcher(query).matches(title, '', true), false);
  }
});
