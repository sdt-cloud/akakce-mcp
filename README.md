# Akakçe MCP

[![CI](https://github.com/sdt-cloud/akakce-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/sdt-cloud/akakce-mcp/actions/workflows/ci.yml)
![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)
![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-green)

**Akakçe MCP** ile ChatGPT, Claude veya Gemini üzerinden ürün arayabilir, mağaza tekliflerini karşılaştırabilir ve fiyat geçmişini inceleyebilirsiniz. BİM, A101 ve ŞOK aktüel katalogları da dahildir.

<a id="hızlı-kurulum"></a>

## Yapay zekâya bağlanın

Aşağıdaki **MCP sunucu adresini** kopyalayın ve kullandığınız uygulamayı seçin. Bilgisayarınıza kurulum yapmanız gerekmez.

```text
https://akakce-mcp.vercel.app/mcp
```

[ChatGPT](#chatgpt) · [Claude](#claude) · [Gemini](#gemini) · [Gemini CLI](#gemini-cli) · [Örnek sorgular](#örnek-sorgular)

| Bağlantı ayarı | Girilecek değer |
| --- | --- |
| Ad | Akakçe MCP |
| Bağlantı türü | Streamable HTTP |
| Kimlik doğrulama | Yok. API anahtarı, Client ID veya Client Secret gerekmez. |

> Bu bağımsız proje Akakçe, BİM, A101 veya ŞOK ile resmî bir ortaklığa sahip değildir. Sunucu herkese açıktır. Arama metniniz fiyat sağlayıcısına iletildiği için sorguya kişisel bilgi eklemeyin.

### ChatGPT

1. [ChatGPT Eklentiler](https://chatgpt.com/plugins) sayfasında **+ → Add custom MCP server** seçeneğini açın.
2. Adı **Akakçe MCP** olarak girin. **Connection** alanına yukarıdaki adresi yapıştırın ve **No authentication** seçin.
3. Güvenlik uyarısını okuyun. Devam etmek istiyorsanız onay kutusunu işaretleyip **Create as a plugin** seçeneğine tıklayın.
4. Yeni bir sohbette `@` yazıp **Akakçe MCP**’yi seçin ve [ilk sorgunuzu](#örnek-sorgular) gönderin.

Ekleme seçeneğini göremiyorsanız [OpenAI’ın bağlantı ve çalışma alanı izinleri rehberini](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) kontrol edin.

### Claude

1. [Claude bağlayıcılarını](https://claude.ai/customize/connectors) açın. **+ Add → Add custom connector** seçeneğini seçin.
2. Sunucu adresini yapıştırıp **Continue** düğmesine basın.
3. Adı **Akakçe MCP**, oturum açma yöntemini **No sign-in** olarak doğrulayıp **Add** düğmesine basın.
4. Sohbette **+ → Connectors** menüsünden **Akakçe MCP**’yi etkinleştirin.

Claude Free planında bir özel bağlayıcı eklenebilir. Kurumsal hesaplar için [Claude’un özel bağlayıcı rehberine](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) bakın.

### Gemini

[Google’ın yardım sayfasına](https://support.google.com/gemini/answer/17209137?hl=en) göre bu özellik şu anda ABD’de ve İngilizce olarak sunuluyor. Kullanmak için 18 yaşını doldurmuş olmanız, kişisel Google hesabınızla oturum açmanız ve geçmişi etkinleştirmeniz gerekiyor. Türkiye’de bu menü görünmeyebilir. Terminal kullanıyorsanız [Gemini CLI](#gemini-cli) adımlarını izleyebilirsiniz.

1. Bilgisayarda [Gemini Bağlı Uygulamalar](https://gemini.google.com/apps) sayfasını açın.
2. **Custom apps** bölümünde sunucu adresini ilgili alana yapıştırın. Daha önce uygulama eklediyseniz **Add a custom app** seçeneğine tıklayın.
3. **Next** ile devam edin, izinleri inceleyin ve bağlantıyı tamamlayın. Sohbette `@` ile uygulamayı seçin.

### Gemini CLI

[Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) kuruluysa terminalde şu komutu çalıştırın.

```bash
gemini mcp add --transport http akakce https://akakce-mcp.vercel.app/mcp
```

<a id="ilk-sorgu"></a>

### Örnek sorgular

> Akakçe MCP ile yalnızca RX 9060 XT 16 GB ekran kartlarını ara. OEM paketleri ve hazır sistemleri çıkar. En ucuz üç kartı satıcı, kargo ve ürün bağlantısıyla listele.

> TP-Link RE305 için Vatan Bilgisayar fiyatını kontrol et. Stok bilgisi olmayan piyasa fiyatını satış tekliflerinden ayrı göster.

> Bu hafta BİM, A101 ve ŞOK kataloglarında airfryer var mı? En ucuzunu Akakçe’deki fiyatıyla karşılaştır.

### Bağlantıyı kontrol edin

- Sunucu **12 araç** sunar. Araç listesinde ürün araması için `akakce_search`, mağaza teklifleri için `akakce_get_product_offers` görünür.
- Paylaşılan adresi tarayıcıda açtığınızda `405 Method Not Allowed` görebilirsiniz. Adresi uygulamanın MCP bağlantı alanına yapıştırın ve sondaki `/mcp` bölümünü koruyun.
- `429` yanıtı alırsanız tekrar denemeden önce `Retry-After` süresini bekleyin. [Kullanım sınırlarını inceleyin](#bağlantıyı-paylaşırken).

## MCP araçları

### Akakçe.com

| Araç | Açıklama |
| --- | --- |
| `akakce_search` | Model, kapasite ve ürün türünü kontrol ederek arama yapar. İstenmeyen OEM paketlerini, hazır sistemleri ve tanınan aksesuarları eler. Fiyat veya popülerliğe göre sıralamayı ve sayfalamayı destekler. |
| `akakce_get_product_offers` | Erişilebilen satıcı tekliflerini, kargo ve stok bilgilerini listeler. `seller` ile mağazayı filtreler. Stoku doğrulanamayan piyasa fiyatlarını ayrı gösterir. |
| `akakce_get_price_history` | Akakçe fiyat geçmişi tablosu, kayıtlı en düşük ve en yüksek fiyat |
| `akakce_autocomplete` | Akakçe anlık arama önerileri |
| `akakce_compare_product_prices` | Ayrıntı sayfası bulunan en fazla 5 ürünün satıcı tekliflerini karşılaştırır. |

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

Uzak sunucu yerine projeyi kendi bilgisayarınızda veya sunucunuzda çalıştırabilirsiniz. Vite için Node.js 20 serisinde en az 20.19 veya Node.js 22.12 ve üzeri gerekir.

```bash
git clone https://github.com/sdt-cloud/akakce-mcp.git
cd akakce-mcp
npm ci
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

Projenin paylaşılan sunucusu (`akakce-mcp.vercel.app`) GitHub üzerinden Vercel’e bağlıdır. Vercel, `main` dalına gönderilen değişiklikleri canlıya alır ve pull request’ler için önizleme oluşturur.

### Özel kullanım paneli

`/istatistik` canlı Vercel sunucusunun yönetici ekranıdır. Oturum açmadan rapor alınamaz.
Kurulum için aşağıdaki değişkenleri yalnızca **Production** ortamına ekleyin ve yeniden dağıtın.

- `KV_REST_API_URL`, `KV_REST_API_TOKEN` — Upstash Redis REST bağlantısı. Vercel Marketplace bunları otomatik ekleyebilir. Alternatif olarak `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN` kullanılabilir.
- `STATS_ADMIN_KEY` — parola yöneticisiyle veya `openssl rand -hex 32` ile oluşturulmuş bağımsız, rastgele bir yönetici anahtarı. Depoya, istemci koduna veya URL’ye koymayın. Redis bağlantı anahtarlarını giriş için kullanmayın.

Yönetici oturumu 8 saat geçerlidir. Anahtar değiştiğinde yeniden dağıtın. Önceki dağıtımların erişim korumasını açık tutun.
Önizleme, yerel sunucu ve stdio kayıt yapmaz. Redis işlemi yanıtı bekletmez. Kayıt hataları `STATS_WRITE_FAILED` olarak bildirilir ve sayılarda eksiklere neden olabilir. Önceden gerçekleşen istekler geri yüklenmez.

**Neler sayılır?** Giriş kontrollerini geçip MCP işleyicisine ulaşan istekler. Araç çağrıları ile protokol işlemleri ayrıdır. Ürün sorgusu, `akakce_search` ve `akakce_compare_product_prices` çağrılarını kapsar. İlk sonuçtaki ürün başlığı sayılır. Bu sıralama arama metnini veya satın alma davranışını göstermez. Hatalar JSON-RPC ve araç yanıtından belirlenir. Süre, ağ gecikmesi hariç sunucudaki araç işlemidir.

**Gizlilik ve saklama.** Panel Redis'e ham IP, istemci başlığı, MCP parametreleri, sohbet veya arama metni yazmaz. İstemci ailesi User-Agent üzerinden tahmin edilir. Ağ adresi (IPv6 için ağ öneki) ve aile, günlük değişen anahtarlı özetle tekilleştirilir. Bu özetler Türkiye saatiyle ertesi gün 00.01'de silinir. Ortak servisler birçok kullanıcıyı tek kaynak gibi gösterebilir. Günlük sayaçlar ve ilk ürün başlıkları bugünü de içeren 30 günlük pencerede tutulur. Günlük tekil kaynak sayısı 50.000 ile sınırlıdır. Günlük özet 384 alana ulaştığında yeni ürün başlıkları eklenmez. Araçlar bu yönetici verilerini döndürmez.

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

`/mcp` herkese açık, salt okunur bir hizmettir. Bağlantıya sahip olan herkes araçları kullanabilir. Arama metni ilgili fiyat sağlayıcısına iletilir. Sorgulara kişisel bilgi veya erişim anahtarı yazmayın. Paylaşılan sunucuda [kullanım sayaçları](#özel-kullanım-paneli) tutulur. Araçlardan gelen mağaza metinlerini veri olarak değerlendirin.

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
