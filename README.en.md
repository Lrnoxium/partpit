<p align="center"><img src="ui/src/icon.svg" width="96" alt=""></p>
<h1 align="center">Partpit</h1>
<p align="center">Keep track of your electronic parts, projects and files. Windows and Android.<br><a href="README.md">Türkçe</a></p>

![Partpit overview](docs/windows-ozet.webp)

Record the resistors, sensors, boards and batteries you own, with quantity and purchase price. Put what a project needs in the cart and press **Harca** (spend): stock goes down and the cost lands on the project.

- **Stock:** record date, purchase price, location, supplier, low-stock warning
- **144 part types**, each with a photo and its own specs: 4S/6S, mAh, C rating and connector for LiPo; value, power and tolerance for resistors, and so on
- **Cart and projects:** spend, undo, cost per project
- **Files:** schematics, code, datasheets and 3D models next to the project
- **Phone and PC sync** over your own Wi-Fi, directly between the two devices, encrypted
- **No account, no server:** your records stay on your devices. Backup and Excel export included.

![Android screens](docs/android.webp)

## Download

[Latest release](https://github.com/Lrnoxium/partpit/releases/latest)

- **Windows 10/11 (64-bit):** run `Partpit Kurulum.exe` from the zip, or copy the `Kurulumsuz USB surumu` folder to use it without installing. The program is not code-signed, so Windows may warn you the first time.
- **Android 8 or later (arm64):** download the APK, open it and install.

The app's interface is Turkish only for now. Translations are welcome.

## Building

On Debian/Ubuntu: Go 1.26+, Node 22+, JDK 17+, Python 3 (Pillow, Playwright), Google Chrome, and `mingw-w64 nsis icoutils aapt dalvik-exchange zipalign apksigner libandroid-23-java`.

```sh
(cd ui && npm ci && npm test && npm run build)
go test ./internal/store ./internal/link
./build.sh          # cikti/Partpit.exe and cikti/Partpit Kurulum.exe
android/build.sh    # cikti/Partpit.apk
```

Without a key, `android/build.sh` creates a local signing key. To use your own: `ANAHTAR=/path/key.p12 android/build.sh`, with its password in `parola.txt` next to it.

The core is Go with SQLite, the interface is Preact and TypeScript served locally, shown in WebView2 on Windows and WebView on Android. Some names still say `atolyem`, the app's former name; they are kept so existing records are found.

**Made by** [@Lrnoxium](https://github.com/Lrnoxium)

## Licence

The code is under the [MIT licence](LICENSE). Part photos come from Wikimedia Commons and keep their own licences: [ui/foto/KAYNAKLAR.md](ui/foto/KAYNAKLAR.md). Components used: [THIRD_PARTY.md](THIRD_PARTY.md).
