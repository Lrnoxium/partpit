#!/bin/bash
# Arayüz + exe + kurulum dosyasını üretir. Çıktılar: cikti/
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p packaging/build
[ -f packaging/build/partpit.ico ] || python3 packaging/make_icon.py
[ -f packaging/build/yan.bmp ] || python3 packaging/make_side.py
(cd ui && npx tsc --noEmit && node build.mjs --quiet >/dev/null)
(cd packaging && x86_64-w64-mingw32-windres --preprocessor=cpp --preprocessor-arg=-xc-header --preprocessor-arg=-DRC_INVOKED -c 65001 -i app.rc -O coff -o ../rsrc_windows_amd64.syso)
mkdir -p cikti
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags '-s -w -H windowsgui' -o cikti/Partpit.exe .
(cd packaging && makensis -V2 -INPUTCHARSET UTF8 "-DKAYNAK=$PWD/../cikti/Partpit.exe" "-DCIKTI=$PWD/../cikti/Partpit Kurulum.exe" "-DLISANS=$PWD/../THIRD_PARTY.md" kurulum.nsi)
ls -la cikti
