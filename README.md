# Aktüel MCP

[![CI](https://github.com/sdt-cloud/akakce-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/sdt-cloud/akakce-mcp/actions/workflows/ci.yml)
![MCP](https://img.shields.io/badge/MCP-2025--03--26-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-green)

**BİM, A101 ve ŞOK** marketlerinin haftalık aktüel ürün kataloglarını, fiyatlarını, geçerlilik tarihlerini ve broşür görsellerini canlı olarak okuyup yapay zekâ istemcilerine (Claude Desktop, Cursor, Gemini CLI vb.) sunan bir **Model Context Protocol (MCP)** sunucusu. Bulunan ürünler Akakçe'deki çevrimiçi piyasa fiyatıyla da karşılaştırılabilir.

> **Önemli:** Bu proje Akakçe, BİM, A101 veya ŞOK ile hiçbir resmi bağı, ortaklığı veya onayı olmayan, yalnızca eğitim ve kişisel fiyat araştırması amacıyla geliştirilmiş **resmi olmayan (unofficial)** bir projedir.

## Bu repoda iki proje var

| Dal | Proje | Ne yapar |
| --- | --- | --- |
| `main` (bu dal) | **Aktüel MCP** | BİM / A101 / ŞOK aktüel katalogları, broşürler, Akakçe kıyaslaması, web konsolu |
| [`akakce-vercel`](https://github.com/sdt-cloud/akakce-mcp/tree/akakce-vercel) | **Akakçe MCP** | Akakçe.com ürün araması, satıcı teklifleri, fiyat geçmişi. Vercel'de barındırılan uzak MCP sunucusu |

Claude veya ChatGPT'ye kurulum gerektirmeden bağlanabilen **Akakçe MCP** için [kurulum rehberine](https://github.com/sdt-cloud/akakce-mcp/tree/akakce-vercel#h%C4%B1zl%C4%B1-kurulum) bakın.

## MCP araçları

| Araç | Açıklama |
| --- | --- |
| `aktuel_bu_hafta(market, onlyActiveOrUpcoming?, limitPerMarket?, forceRefresh?)` | Seçilen marketin (veya hepsinin) güncel haftalık kataloğu, kampanya tarihleri ve broşür bilgileri |
| `aktuel_urun_ara(query, market?, category?, sortBy?, timing?, limit?)` | Türkçe karakter uyumlu, yazım hatası toleranslı ve eş anlamlı (`kettle → su ısıtıcı`, `airfryer → yağsız fritöz`) ürün araması |
| `aktuel_kategori(kategori, market?, sortBy?, limit?)` | `elektronik`, `mutfak`, `kamp`, `ev_yasam`, `yapi_oto`, `oyuncak`, `giyim`, `gida` kategorilerinde fırsat karşılaştırması |
| `aktuel_takvim(market?, gun?, durum?)` | Salı–Cumartesi döngüsündeki aktif ve yaklaşan kampanya takvimi |
| `aktuel_liste_tara(items, market?)` | Alışveriş listesini (en fazla 50 ürün) üç markette tarayıp en ucuz eşleşmeleri ve tahmini sepet toplamını hesaplar |
| `aktuel_brosurler(market?, forceRefresh?)` | Haftalık broşür sayfalarının yüksek çözünürlüklü görsel adresleri |
| `aktuel_piyasa_karsilastir(query, market?)` | Aktüel ürün fiyatını Akakçe'deki canlı çevrimiçi piyasa fiyatıyla kıyaslar |

Tüm araç parametreleri [zod](https://zod.dev) ile doğrulanır. Geçersiz bir değer gönderildiğinde araç dış sitelere hiç istek atmadan `isError: true` ve alan bazlı hata listesi (`issues`) döndürür.

**MCP kaynakları:** `mcp://aktuel/server/info`, `mcp://aktuel/takvim/bu-hafta`, `mcp://aktuel/marketler/durum`

## Kurulum

Node.js 20 veya üzeri gerekir.

```bash
git clone https://github.com/sdt-cloud/akakce-mcp.git
cd akakce-mcp
npm install
cp .env.example .env   # isteğe bağlı: GEMINI_API_KEY ve diğer ayarlar
```

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | Web konsolu + `POST /mcp` (geliştirme, port 3000) |
| `npm run mcp:stdio` | Claude Desktop / Cursor için stdio MCP sunucusu |
| `npm run build` | Web konsolunu `dist/` klasörüne derler |
| `npm start` | Üretim modu: derlenmiş konsolu ve MCP uç noktasını sunar (önce `npm run build`) |
| `npm run lint` | TypeScript tür kontrolü |
| `npm test` | Birim testleri (`node:test`) |

### Claude Desktop / Cursor (stdio)

```json
{
  "mcpServers": {
    "aktuel": {
      "command": "npx",
      "args": ["tsx", "/tam/yol/akakce-mcp/src/stdio.ts"]
    }
  }
}
```

### HTTP

```bash
curl -X POST http://localhost:3000/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"aktuel_urun_ara","arguments":{"query":"kettle","limit":5}}}'
```

## Web konsolu ve broşür görüntüleyici

- **Canlı katalog ve Akakçe kıyaslaması:** Arama sonuçlarında tek tıkla piyasa kıyaslaması ve **Broşürde Gör** modalı.
- **Yakınlaştırılabilir broşür modalı (`POST /api/brochures/locate-products`):** Tıklanan ürünün katalog sayfasındaki konumunu Gemini ile bounding box olarak işaretler ve sonucu önbelleğe alır. `GEMINI_API_KEY` gerektirir.

## Güvenlik ve kaynak kullanımı

Sunucu internete açık çalıştırılabilecek şekilde sağlamlaştırılmıştır:

- **SSRF koruması:** Broşür uç noktası yalnızca izinli market alan adlarından (`bim.com.tr`, `a101.com.tr`, `sokmarket.com.tr`, `ceptesok.com`, `aktuel-urunler.com` ve alt alan adları) görsel indirir. IP adresleri, kimlik bilgili URL'ler ve özel/iç ağ adreslerine çözülen alan adları reddedilir. Yönlendirmeler her adımda yeniden doğrulanır.
- **Boyut sınırı:** İndirilen görseller en fazla 8 MB olabilir. Sınır hem `Content-Length` başlığında hem de akış sırasında denetlenir.
- **Hız sınırı:** IP başına dakikada broşür uç noktası için 10, `/mcp` için 60 istek (ortam değişkenleriyle ayarlanabilir).
- **Sınırlı önbellek:** Tüm önbellekler boyut sınırlı LRU yapısındadır ve süresi dolan kayıtları temizler. Böylece uzun süre çalışan bir sunucuda bellek kullanımı sürekli büyümez.
- **Ayrıştırıcı sağlığı:** Hedef sitelerin HTML yapısı değişip sonuç çıkmazsa stderr'e uyarı yazılır ve son uyarılar `GET /api/health` yanıtındaki `parserWarnings` alanında görünür.

### Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `GEMINI_API_KEY` | — | Broşürde ürün konumlandırma için gerekli |
| `PORT` | `3000` | HTTP portu |
| `TRUST_PROXY` | — | Ters vekil arkasında gerçek istemci IP'si için (ör. `1`) |
| `BROSUR_RATE_LIMIT_PER_MIN` | `10` | Broşür uç noktası dakikalık istek sınırı |
| `MCP_RATE_LIMIT_PER_MIN` | `60` | `/mcp` dakikalık istek sınırı |
| `BROSUR_IZINLI_HOSTLAR` | — | İzin listesine eklenecek ek alan adları (virgülle ayrılmış) |

## Proje yapısı

```text
server.ts                  Express: /mcp, /api/health, /api/brochures/locate-products
src/stdio.ts               stdio MCP taşıma katmanı
src/mcp/                   Araç tanımları, doğrulama ve market/Akakçe istemcileri
src/server/                Broşür görsel analizi ve URL güvenliği
src/utils/                 Arama, önbellek ve ayrıştırıcı sağlığı yardımcıları
src/components/            React web konsolu
tests/                     Birim testleri
```

## Lisans

[MIT](LICENSE). Veriler ilgili sitelerin kamuya açık sayfalarından alınır. Lütfen hedef sitelerin kullanım koşullarına saygı gösterin ve sunucuyu makul istek hızlarında kullanın.
