; Partpit kurulumu: yönetici izni istemez, yalnızca bu kullanıcıya kurar.
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "FileFunc.nsh"

!define AD "Partpit"
!define EXE "Partpit.exe"
; 1.2 ve öncesinde uygulamanın adı Atölyem'di. Kayıt defteri anahtarı ve veri klasörü aynı kalır, eski dosya ve kısayollar kaldırılır.
!define ESKI_AD "Atölyem"
!define ESKI_EXE "Atolyem.exe"
!define SURUM "1.3.0"
!define KALDIR "Software\Microsoft\Windows\CurrentVersion\Uninstall\Atolyem"

Name "${AD}"
OutFile "${CIKTI}"
InstallDir "$LOCALAPPDATA\Programs\Partpit"
InstallDirRegKey HKCU "Software\Atolyem" "Kurulum"
RequestExecutionLevel user
BrandingText "${AD} ${SURUM}"
VIProductVersion "1.3.0.0"
VIAddVersionKey /LANG=1055 "ProductName" "${AD}"
VIAddVersionKey /LANG=1055 "FileDescription" "${AD} kurulumu"
VIAddVersionKey /LANG=1055 "FileVersion" "${SURUM}"
VIAddVersionKey /LANG=1055 "ProductVersion" "${SURUM}"
VIAddVersionKey /LANG=1055 "CompanyName" "${AD}"
VIAddVersionKey /LANG=1055 "LegalCopyright" "MIT, Lrnoxium"

!define MUI_ICON "build/partpit.ico"
!define MUI_UNICON "build/partpit.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "build/yan.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "build/yan.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH FitControl
!define MUI_WELCOMEPAGE_TITLE "${AD} kurulumu"
!define MUI_WELCOMEPAGE_TEXT "Elektronik malzemelerini, projelerini ve dosyalarını takip etmek için ${AD} bu bilgisayara kurulacak.$\r$\n$\r$\nDaha önce kurduysan kayıtların olduğu gibi kalır, yalnızca uygulama yenilenir.$\r$\n$\r$\nDevam etmek için Kur düğmesine bas."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "${AD} uygulamasını aç"
!define MUI_FINISHPAGE_TITLE "${AD} kuruldu"
!define MUI_FINISHPAGE_TEXT "Masaüstündeki ve Başlat menüsündeki simgeden açabilirsin."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Turkish"

; Uygulama açıkken dosyası değiştirilemez: kapatılmasını iste.
!macro BEKLE UN
Function ${UN}Bekle
  dene:
    IfFileExists "$INSTDIR\${EXE}" 0 eski
    ClearErrors
    FileOpen $0 "$INSTDIR\${EXE}" a
    IfErrors acik
    FileClose $0
  eski:
    IfFileExists "$INSTDIR\${ESKI_EXE}" 0 bitti
    ClearErrors
    FileOpen $0 "$INSTDIR\${ESKI_EXE}" a
    IfErrors acik
    FileClose $0
    Goto bitti
  acik:
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${AD} şu an açık. Kapatıp Yeniden Dene düğmesine bas." /SD IDCANCEL IDRETRY dene
    Abort
  bitti:
FunctionEnd
!macroend
!insertmacro BEKLE ""
!insertmacro BEKLE "un."

Section "Kur"
  Call Bekle
  SetOutPath "$INSTDIR"
  File "/oname=${EXE}" "${KAYNAK}"
  File "/oname=LISANSLAR.txt" "${LISANS}"
  WriteUninstaller "$INSTDIR\Kaldir.exe"
  Delete "$INSTDIR\${ESKI_EXE}"
  Delete "$SMPROGRAMS\${ESKI_AD}.lnk"
  Delete "$DESKTOP\${ESKI_AD}.lnk"
  CreateShortcut "$SMPROGRAMS\${AD}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateShortcut "$DESKTOP\${AD}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  WriteRegStr HKCU "Software\Atolyem" "Kurulum" "$INSTDIR"
  WriteRegStr HKCU "${KALDIR}" "DisplayName" "${AD}"
  WriteRegStr HKCU "${KALDIR}" "DisplayVersion" "${SURUM}"
  WriteRegStr HKCU "${KALDIR}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${KALDIR}" "Publisher" "${AD}"
  WriteRegStr HKCU "${KALDIR}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KALDIR}" "UninstallString" '"$INSTDIR\Kaldir.exe"'
  WriteRegStr HKCU "${KALDIR}" "QuietUninstallString" '"$INSTDIR\Kaldir.exe" /S'
  WriteRegDWORD HKCU "${KALDIR}" "NoModify" 1
  WriteRegDWORD HKCU "${KALDIR}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${KALDIR}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  Call un.Bekle
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\LISANSLAR.txt"
  Delete "$INSTDIR\Kaldir.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${AD}.lnk"
  Delete "$DESKTOP\${AD}.lnk"
  RMDir /r "$LOCALAPPDATA\Atolyem Pencere"
  DeleteRegKey HKCU "${KALDIR}"
  DeleteRegKey HKCU "Software\Atolyem"
  ; Kayıtlar kullanıcıya aittir: sormadan silinmez.
  IfFileExists "$LOCALAPPDATA\Atolyem\atolyem.db" 0 son
    MessageBox MB_YESNO|MB_ICONQUESTION "Malzeme kayıtların, projelerin ve sakladığın dosyalar bu bilgisayarda kalsın mı?$\r$\n$\r$\nHayır dersen hepsi kalıcı olarak silinir." /SD IDYES IDYES son
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Bütün kayıtlar ve dosyalar silinecek, geri getirilemez. Emin misin?" /SD IDNO IDNO son
    RMDir /r "$LOCALAPPDATA\Atolyem"
  son:
SectionEnd
