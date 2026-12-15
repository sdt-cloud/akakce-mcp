# Akakçe MCP

[![CI](https://github.com/sdt-cloud/akakce-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/sdt-cloud/akakce-mcp/actions/workflows/ci.yml)
![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)
![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-green)

**Akakçe.com üzerinde canlı ürün araması** yapan, satıcı fiyatlarını karşılaştıran ve fiyat geçmişini getiren bir **Model Context Protocol (MCP)** sunucusu. Claude, ChatGPT ve Gemini'ye birkaç adımda eklenir, hesap veya API anahtarı gerekmez. Ek olarak **BİM, A101 ve ŞOK** haftalık aktüel kataloglarını da sorgulayabilir.

> **Önemli:** Bu proje Akakçe.com, BİM, A101 veya ŞOK ile hiçbir resmi bağı, ortaklığı veya onayı olmayan, yalnızca eğitim ve kişisel fiyat araştırması amacıyla geliştirilmiş **resmi olmayan (unofficial)** bir projedir.

## Hızlı kurulum

Kurulum gerektirmeyen uzak MCP sunucusunun adresi:

```text
https://akakce-mcp.vercel.app/mcp
```

Aşağıdaki adımlarda bu adresi kopyalayıp yapıştırmanız yeterli. Kimlik doğrulama sorulursa **kimlik doğrulama yok** seçeneğini seçin, Client ID ve Client Secret alanlarını boş bırakın.

### Claude

1. [claude.ai](https://claude.ai) adresinde **Customize → Connectors** bölümünü açın.
2. **+ Add → Custom → Web** seçeneğini seçin.
3. Ad olarak **Akakçe MCP** girin, yukarıdaki adresi yapıştırın ve **Continue** seçeneğine basın.
4. Kimlik doğrulama ekranı açılırsa **No sign in** seçip bağlayıcıyı ekleyin.
5. Sohbet kutusundaki **+ → Connectors** menüsünden **Akakçe MCP**'yi açın.

Claude Free planında bir özel bağlayıcı eklenebilir. Ayrıntılar için [Claude özel bağlayıcı rehberine](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) bakın.

### ChatGPT

1. [chatgpt.com](https://chatgpt.com) adresinde **Plugins (Eklentiler) → + → Add custom MCP server** bölümünü açın.
2. Ad olarak **Akakçe MCP**, bağlantı olarak yukarıdaki adresi girin. Kimlik doğrulama seçeneği varsa **No authentication** seçin.
3. Uyarıyı inceleyip **Create as a plugin** ile devam edin. Araç listesinde `akakce_search` ve `akakce_get_product_offers` göründüğünü kontrol edin.
4. Yeni bir sohbet açın, mesaj kutusuna **@** yazıp **Akakçe MCP**'yi seçin.

Menü adları hesap planına ve çalışma alanı izinlerine göre değişebilir. Ayrıntılar için [ChatGPT özel MCP rehberine](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) bakın.

### Gemini

1. Bilgisayardan [gemini.google.com](https://gemini.google.com) adresine kişisel Google hesabınızla girin.
2. **Ayarlar ve yardım → Bağlı Uygulamalar** bölümünü açın. Alternatif yol: kenar çubuğunda **Özelleştir → Bağlayıcılar → + Özel**.
3. **Özel uygulamalar** altında **Özel uygulama ekle**'ye tıklayın.
4. **MCP Sunucu URL'si** alanına yukarıdaki adresi yapıştırın. **Gelişmiş ayarlar** (Client ID / Secret) boş kalsın, **İleri**'ye tıklayın.
5. Güvenlik uyarısındaki onay kutusunu işaretleyip **Bağlan**'a tıklayın. Görünen ad olarak **Akakçe MCP** verin.

Özel uygulamalar yalnızca web üzerinden eklenir, eklendikten sonra mobil uygulamada da kullanılabilir. Özelliğin hangi hesaplarda açık olduğunu [Gemini özel uygulamalar yardım sayfasından](https://support.google.com/gemini/answer/17209137) kontrol edebilirsiniz.

Gemini CLI kullanıyorsanız tek komut yeterli:

```bash
gemini mcp add --transport http akakce https://akakce-mcp.vercel.app/mcp
```

### İlk sorgu

> Akakçe MCP'yi kullanarak RX 9060 XT 16 GB modellerini ara. En ucuz üç modeli fiyat, satıcı, stok ve Akakçe ürün bağlantısıyla listele.

> Bu hafta BİM, A101 ve ŞOK aktüelinde airfryer var mı? En ucuzunu Akakçe'deki online fiyatla karşılaştır.

`/mcp` adresi yapay zekâ istemcileri içindir. Tarayıcıda doğrudan açıldığında `405 Method Not Allowed` dönmesi normaldir.

## MCP araçları

### Akakçe.com

| Araç | Açıklama |
| --- | --- |
| `akakce_search` | Akakçe canlı ürün araması: en düşük fiyat, satıcı sayısı, ürün linki. Popülerlik / en ucuz / en pahalı sıralama, sayfalama ve `fetchAll` ile tüm sayfaları tarama |
| `akakce_get_product_offers` | Bir ürünün tüm mağaza teklifleri (Hepsiburada, Trendyol, Amazon, n11, İdefix, PttAVM vb.), kargo, stok, varyantlar ve teknik özellikler |
| `akakce_get_price_history` | Akakçe fiyat geçmişi tablosu, kayıtlı en düşük ve en yüksek fiyat |
| `akakce_autocomplete` | Akakçe anlık arama önerileri |
| `akakce_compare_product_prices` | Aramadaki ilk N ürünün (en fazla 5) satıcı tekliflerini paralel karşılaştırır |

### BİM, A101 ve ŞOK aktüel

| Araç | Açıklama |
| --- | --- |
| `aktuel_bu_hafta` | Seçilen marketin (veya hepsinin) haftalık kataloğu, kampanya tarihleri ve broşür bilgileri |
| `aktuel_urun_ara` | Türkçe karakter uyumlu, yazım hatası toleranslı ve eş anlamlı (`kettle → su ısıtıcı`) ürün araması |
| `aktuel_kategori` | `elektronik`, `mutfak`, `kamp`, `ev_yasam`, `yapi_oto`, `oyuncak`, `giyim`, `gida` kategorilerinde karşılaştırma |
| `aktuel_takvim` | Aktif ve yaklaşan kampanya takvimi |
| `aktuel_liste_tara` | Alışveriş listesini (en fazla 50 ürün) üç markette tarayıp en ucuz sepeti hesaplar |
| `aktuel_brosurler` | Haftalık broşür sayfalarının görsel adresleri |
| `aktuel_piyasa_karsilastir` | Aktüel ürün fiyatını Akakçe'deki online piyasa fiyatıyla kıyaslar |

Tüm parametreler [zod](https://zod.dev) ile doğrulanır. Geçersiz bir değerde araç dış sitelere istek atmadan alan bazlı hata listesi döndürür.

---

## Kendi bilgisayarınızda çalıştırma

Uzak sunucu yerine projeyi kendi bilgisayarınızda veya sunucunuzda çalıştırabilirsiniz. Node.js 20 veya üzeri gerekir.

```bash
git clone https://github.com/sdt-cloud/akakce-mcp.git
cd akakce-mcp
npm install
cp .env.example .env   # isteğe bağlı ayarlar
```

| Komut | Açıklama |
| --- | --- |
| `npm run mcp:stdio` | Claude Desktop, Cursor, Antigravity gibi masaüstü istemciler için stdio MCP sunucusu |
| `npm run dev` | Web konsolu + `POST /mcp` (http://localhost:3000) |
| `npm run build` ve `npm start` | Üretim modu: derlenmiş web konsolu ve MCP uç noktası |
| `npm run lint` | TypeScript tür kontrolü |
| `npm test` | Birim testleri |

### Masaüstü istemciler (stdio)

Claude Desktop (`claude_desktop_config.json`), Cursor (`~/.cursor/mcp.json`) veya Antigravity (`~/.gemini/antigravity/mcp_config.json`) yapılandırmasına ekleyin. Yolu kendi klasörünüzle değiştirin:

```json
{
  "mcpServers": {
    "akakce": {
      "command": "npx",
      "args": ["tsx", "/tam/yol/akakce-mcp/src/stdio.ts"]
    }
  }
}
```

Windows'ta yol örneği: `"C:\\Users\\kullanici\\akakce-mcp\\src\\stdio.ts"`.

Gemini CLI için:

```bash
gemini mcp add akakce npx tsx /tam/yol/akakce-mcp/src/stdio.ts
```

### HTTP ile deneme

```bash
npm run dev
curl -X POST http://localhost:3000/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"akakce_search","arguments":{"query":"iphone 16","limit":5}}}'
```

### Vercel'e kendiniz dağıtma

Repo, Vercel'e hazır bir sunucusuz uç nokta içerir (`api/mcp.ts`, `vercel.json`):

```bash
npm i -g vercel
vercel --prod
```

Dağıtımdan sonra MCP adresiniz `https://<proje-adı>.vercel.app/mcp` olur.

Resmi sunucu (`akakce-mcp.vercel.app`) Vercel'in GitHub entegrasyonuyla `main` dalına bağlıdır: `main`'e yapılan her push otomatik olarak üretime dağıtılır, pull request'ler için önizleme dağıtımı oluşturulur.

### Web konsolu

`npm run dev` ile açılan konsolda canlı aktüel katalog, Akakçe kıyaslaması ve **Broşürde Gör** modalı bulunur. Broşürde ürün konumlandırma (`POST /api/brochures/locate-products`) Gemini kullanır ve `GEMINI_API_KEY` gerektirir.

### Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `GEMINI_API_KEY` | — | Broşürde ürün konumlandırma için gerekli |
| `PORT` | `3000` | HTTP portu |
| `HOST` | `127.0.0.1` | Express dinleme adresi |
| `APP_URL` | — | Express için izin verilen ek uygulama adresi |
| `TRUST_PROXY` | — | Ters vekil arkasında gerçek istemci IP'si için (ör. `1`) |
| `BROSUR_RATE_LIMIT_PER_MIN` | `10` | Broşür uç noktası dakikalık istek sınırı |
| `MCP_RATE_LIMIT_PER_MIN` | `60` | `/mcp` dakikalık istek sınırı |
| `BROSUR_IZINLI_HOSTLAR` | — | Broşür görselleri için ek izinli alan adları (virgülle ayrılmış) |

## Teklif kapsamı ve hata kodları

Arama ve karşılaştırma, başlıktaki ürün türünü, modelini ve varsa kapasiteyi kontrol eder. Tekil ürün aramalarında OEM paketleri, hazır sistemleri ve tanınan aksesuarları sayfalama öncesi eler. Örneğin RX9060XT araması 8 GB ve 16 GB kartları kapsar. RX 9060 XT 16 GB aramasında 8 GB sürümler elenir. Aksesuar veya hazır sistem istiyorsanız sorguda adını yazın.

Aramada `excludedCount`, ayrıntıda `excludedOfferCount` elenen kayıt sayısını gösterir. Filtre, ürün başlığına ve mevcutsa kategoriye dayanır. Eksik veya hatalı ilan başlıkları yanlış eşleşmeye yol açabilir.

Arama fiyatı Akakçe arama kartına aittir. Satın alma karşılaştırmasında ürün ayrıntısını da kontrol edin.

- `akakce_get_product_offers` ilk sayfa ile Akakçe'nin ek tekliflerini teklif kimliğine göre birleştirir. Ürün başına en fazla iki ek liste isteği yapar. İkinci istekte eksik pazaryerlerine toplu filtre uygular.
- `offers` satıcı tekliflerini, `marketPrices` ise stok durumu doğrulanamayan piyasa fiyatlarını döndürür. Bir mağazanın pazaryerindeki satışı kendi sitesindeki fiyattan farklı olabilir.
- `offerCount` filtreye uyan, `fetchedOfferCount` okunan, `reportedOfferCount` kaynağın bildirdiği teklif sayısıdır. `limit` varsayılan 50, üst sınır 200'dür. `nextOffset` sayıysa sonraki çağrıda aynı ürün ve filtreyle `offset` olarak kullanın. `null` okunan satırların sonunu gösterir. Kaynak toplamının tamamına ulaşılacağı garanti edilmez.
- `lowestPriceTry` kargo hariç en düşük teklif fiyatıdır. Teklif yoksa `null` döner. `cheapestOffer` sıralamasında bilinen kargo bedeli hesaba katılır. Kargo bilinmiyorsa `totalTry` verilmez. `lowestMarketPriceTry` ayrı gösterilir.
- `seller` hem platformu hem satıcıyı arar. `akakce_compare_product_prices` içinde `offerLimit` varsayılan 16, üst sınır 100'dür. `sellers` önizlemenin dışında kalan satıcı adlarını da içerir. `searchLowestPriceTry` filtresiz arama fiyatını korur.
- `akakce_search` her `fetchAll` çağrısında en fazla 16 kaynak sayfası işler. `nextAkakcePage` doluysa `fetchAll=true` ile `startAkakcePage` olarak gönderin. `fetchedAll=true` ancak son blok tamamlandığında döner. `PARTIAL_SEARCH` varsa sonuçlar eksik olabilir.
- `akakce_compare_product_prices` başarıyla incelenen ürünleri `comparedCount`, okunamayanları `failedCount` ile bildirir. Tüm ayrıntılar başarısızsa araç hata döndürür. Geçmiş yoksa `minRecordedTry` ve `maxRecordedTry` alanları boş kalır.

Örnek mağaza sorgusu (`akakce_get_product_offers`)

~~~json
{"productUrlOrId":"52807809","seller":"Vatan Bilgisayar","forceRefresh":true}
~~~

Başarısız araç çağrılarında `isError` ve `error_code` döner. Bir ürünün ayrıntısı alınamazsa karşılaştırmada o üründe `error_code` bulunur. Devam isteği başarısız olduğunda alınabilen satırlar korunur ve `expansionError` döner.

| Hata kodu | Anlamı |
|---|---|
| `INVALID_ARGUMENT`, `UNKNOWN_TOOL` | Parametre veya araç adı hatalı. |
| `PRODUCT_NOT_FOUND`, `PRODUCT_MISMATCH` | Kayıt bulunamadı veya ürün kimliği değişti. |
| `RATE_LIMITED`, `UPSTREAM_BLOCKED` | Kaynak istekleri sınırlandırdı veya doğrulama istedi. |
| `UPSTREAM_TIMEOUT`, `NETWORK_ERROR`, `UPSTREAM_HTTP_ERROR` | Zaman aşımı, bağlantı veya HTTP hatası. |
| `PARSE_ERROR`, `INTERNAL_ERROR` | Veri okunamadı veya beklenmedik bir hata oluştu. |

| `warnings` içindeki kod | Anlamı |
|---|---|
| `MODEL_NOT_FOUND` | Aranan model kodu doğrulanamadı. Alakasız öneriler elendi. |
| `PARTIAL_SEARCH`, `PARTIAL_OFFERS` | Aramanın veya satıcıların bir bölümü alınamadı. |
| `OFFER_EXPANSION_FAILED` | Ek liste alınamadı. `expansionError` ayrıntıyı verir. |
| `OFFER_COUNT_MISMATCH` | Kaynak toplamı ile liste boyutu veya iki kaynak sayımı çelişiyor. |
| `NO_OFFERS`, `MARKET_PRICE_ONLY` | Eşleşen satıcı teklifi yok veya yalnız piyasa fiyatı var. |
| `PRICE_MISMATCH` | Piyasa fiyatı tekliflerden düşük veya karşılaştırma fiyatı aramadan farklı. |
| `MARKET_PARSE_ERROR` | Piyasa fiyatları tam okunamadı. |

## Güvenlik

- **Akakçe istekleri** yalnızca `https://akakce.com`, `www.akakce.com` ve `api6.akakce.com` adreslerine gider. Yönlendirmeler her adımda denetlenir.
- **Broşür görselleri** yalnızca izinli market alan adlarından indirilir. İç ağ adreslerine çözülen alan adları hem doğrulama anında hem bağlantı anında (DNS sabitleme) reddedilir. Görseller en fazla 8 MB olabilir.
- **Gizlilik** için ortak ürün geçmişi MCP kaynaklarından kaldırıldı. Sağlık yanıtı yalnızca ayrıştırma uyarılarının sayısını gösterir. Arama sorgusu bu uyarılara yazılmaz.
- **Yerel kullanım** için Express varsayılan olarak yalnızca bu bilgisayarda dinler. Ücretli broşür görsel analizi yerel kullanıma ayrılmıştır ve ters vekil yapılandırıldığında kapatılır. Vercel MCP işlevi bu analizi sunmaz.

### Bağlantıyı paylaşırken

`/mcp` herkese açık, salt okunur bir hizmettir. Bağlantıya sahip olan herkes araçları kullanabilir. Arama metni ilgili fiyat sağlayıcısına iletilir. Sorgulara kişisel bilgi veya erişim anahtarı yazmayın. Araçlardan gelen mağaza metinlerini veri olarak değerlendirin.

| HTTP denetimi | Varsayılan sınır |
|---|---|
| IP başına istek | 60 saniyede 60 |
| IP başına işlem bütçesi | 60 saniyede 30 puan |
| Eşzamanlı işlem | IP başına 4, çalışan sunucu örneği başına 12 |
| Sunucu örneği | 60 saniyede 120 işlem puanı ve 240 dış istek |
| Tek çağrı | En fazla 40 dış istek, dış bağlantılar için 45 saniyelik süre |
| Veri boyutu | 32 KiB istek gövdesi, 3 MiB MCP yanıtı, kaynak yanıtı başına 6 MiB ve çağrı başına toplam 32 MiB okuma bütçesi |

Standart araç çağrısı 1 puan, toplu arama (`fetchAll`), karşılaştırma, aktüel araçları ve takvim kaynağı 3 puan tüketir. `forceRefresh` 1 puan ekler. HTTP 429 alırsanız `Retry-After` süresini bekleyin. Birden fazla kullanıcı aynı çıkış IP adresini paylaşabilir.

Sayaçlar sunucu belleğindedir. Vercel yeni örnekler açtığında sayaçlar ayrı çalışır. Proje genelinde tek kota gereken kullanımlarda ayrıca dağıtık sayaç veya platform güvenlik duvarı gerekir. Uygulama sınırları tek başına harcama tavanı sağlamaz.

## Proje yapısı

```text
api/mcp.ts                 Vercel sunucusuz MCP uç noktası
server.ts                  Express: /mcp, /api/health, /api/brochures/locate-products
src/stdio.ts               stdio MCP taşıma katmanı
src/mcp/                   Araç tanımları, doğrulama, Akakçe ve market istemcileri
src/server/                Broşür görsel analizi ve URL güvenliği
src/utils/                 Arama, önbellek ve ayrıştırıcı sağlığı yardımcıları
src/components/            React web konsolu
tests/                     Birim testleri
```

## Lisans

[MIT](LICENSE). Veriler ilgili sitelerin kamuya açık sayfalarından alınır. Lütfen hedef sitelerin kullanım koşullarına saygı gösterin ve sunucuyu makul istek hızlarında kullanın.
