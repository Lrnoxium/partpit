<p align="center"><img src="ui/src/icon.svg" width="96" alt=""></p>
<h1 align="center">Partpit</h1>
<p align="center">Elektronik malzemelerini, projelerini ve dosyalarını takip et. Windows ve Android.<br><a href="README.en.md">English</a></p>

![Partpit özet ekranı](docs/windows-ozet.webp)

Elindeki direnci, sensörü, kartı, pili adedi ve alış fiyatıyla kaydet. Projede kullanacaklarını sepete at, **Harca** de; stoktan düşsün, projenin maliyeti yazılsın.

- **Stok:** kayıt tarihi, alış fiyatı, konum, satıcı, kritik stok uyarısı
- **144 malzeme türü:** her biri fotoğraflı ve kendi özellikleriyle. LiPo için 4S/6S, mAh, C ve konnektör; direnç için değer, güç ve tolerans…
- **Sepet ve projeler:** harcama, geri alma, proje maliyeti
- **Dosyalar:** şema, kod, datasheet ve 3D modeller projenin yanında
- **Telefon ve bilgisayar eşitlemesi:** aynı Wi-Fi'de, doğrudan iki cihaz arasında, şifreli
- **Hesap yok, sunucu yok:** kayıtların cihazında durur. Yedek ve Excel çıktısı alabilirsin.
- **Türkçe ve İngilizce:** ilk açılışta cihazın diliyle başlar, Ayarlar’dan değişir. Para birimi simgesini de oradan seçebilirsin.

![Android ekranları](docs/android.webp)

| Çekmece görünümü | Sepet |
|---|---|
| ![Çekmece görünümü](docs/windows-cekmece.webp) | ![Sepet](docs/windows-sepet.webp) |

## İndir

[Son sürüm](https://github.com/Lrnoxium/partpit/releases/latest)

- **Windows 10/11 (64 bit):** zip'in içindeki `Partpit Kurulum - Setup.exe` kurar. Kurmadan kullanmak için `Kurulumsuz - Portable` klasörünü kopyalaman yeter. Program imzasız olduğu için Windows ilk açılışta uyarı gösterebilir.
- **Android 8 ve üstü (arm64):** APK'yı indir, aç ve kur.

Uygulamanın eski adı Atölyem'di; onun kayıtları Partpit'te olduğu gibi açılır.

## Nasıl çalışıyor?

| Klasör | Ne |
|---|---|
| `main.go`, `internal/` | Çekirdek (Go): SQLite kayıtları, yerel arayüz sunucusu, eşitleme, Windows penceresi (WebView2) |
| `internal/store` | Stok, sepet, proje, dosya, yedek ve iki cihazın kayıtlarını birleştirme |
| `internal/link` | Telefon ve bilgisayar bağlantısı: kodla eşleştirme, karşılıklı TLS, dosya taşıma |
| `ui/` | Arayüz (Preact + TypeScript). Malzeme kataloğu `ui/src/catalog.ts` |
| `dil/` | İngilizce çeviri (`en.json`): arayüz, katalog ve hata iletileri aynı dosyada |
| `android/` | Android kabuğu (Java). Çekirdek `libpartpit.so` olarak paketlenir |
| `packaging/` | Windows simgesi ve kurulum dosyası |

`com.atolyem.app`, `atolyem.db` ve `%LOCALAPPDATA%\Atolyem` gibi eski adlar bilerek duruyor: değişirlerse var olan kayıtlar bulunamaz.

## Derleme

Debian/Ubuntu üzerinde: Go 1.26+, Node 22+, JDK 17+, Python 3 (Pillow, Playwright), Google Chrome, `mingw-w64 nsis icoutils aapt dalvik-exchange zipalign apksigner libandroid-23-java`.

```sh
(cd ui && npm ci && npm test && npm run build)
go test ./dil ./internal/store ./internal/link
./build.sh          # cikti/Partpit.exe ve cikti/Partpit Kurulum.exe
android/build.sh    # cikti/Partpit.apk
```

`android/build.sh` anahtar verilmezse yerel bir imza anahtarı üretir. Kendi anahtarın için: `ANAHTAR=/yol/anahtar.p12 android/build.sh` (parolası yanındaki `parola.txt` dosyasında).

Yalnızca arayüzle uğraşmak için `go run . -sunucu -veri /tmp/deneme -arayuz ui/dist` yeterli; yazdığı adresi tarayıcıda aç.

## Katkı

Hata bildirimi, öneri ve kod katkısı için [issue](https://github.com/Lrnoxium/partpit/issues) ya da pull request aç. Katalogda eksik bir tür ya da değer varsa `ui/src/catalog.ts` dosyasına bir satır, İngilizcesi için de `dil/en.json` dosyasına karşılığını eklemek yeterli. Çevirisi eksik kalan metni testler söyler.

**Geliştiren:** [@Lrnoxium](https://github.com/Lrnoxium)

## Lisans

Kod [MIT](LICENSE) lisanslıdır. Malzeme fotoğrafları Wikimedia Commons'tandır ve kendi lisanslarını taşır: [ui/foto/KAYNAKLAR.md](ui/foto/KAYNAKLAR.md). Kullanılan bileşenler: [THIRD_PARTY.md](THIRD_PARTY.md).
