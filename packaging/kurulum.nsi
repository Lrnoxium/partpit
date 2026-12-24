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
!define SURUM "1.4.0"
!define KALDIR "Software\Microsoft\Windows\CurrentVersion\Uninstall\Atolyem"

Name "${AD}"
OutFile "${CIKTI}"
InstallDir "$LOCALAPPDATA\Programs\Partpit"
InstallDirRegKey HKCU "Software\Atolyem" "Kurulum"
RequestExecutionLevel user
BrandingText "${AD} ${SURUM}"
VIProductVersion "1.4.0.0"
VIAddVersionKey /LANG=1055 "ProductName" "${AD}"
VIAddVersionKey /LANG=1033 "ProductName" "${AD}"
VIAddVersionKey /LANG=1055 "FileDescription" "${AD} kurulumu"
VIAddVersionKey /LANG=1033 "FileDescription" "${AD} setup"
VIAddVersionKey /LANG=1055 "FileVersion" "${SURUM}"
VIAddVersionKey /LANG=1033 "FileVersion" "${SURUM}"
VIAddVersionKey /LANG=1055 "ProductVersion" "${SURUM}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${SURUM}"
VIAddVersionKey /LANG=1055 "CompanyName" "${AD}"
VIAddVersionKey /LANG=1033 "CompanyName" "${AD}"
VIAddVersionKey /LANG=1055 "LegalCopyright" "MIT, Lrnoxium"
VIAddVersionKey /LANG=1033 "LegalCopyright" "MIT, Lrnoxium"

!define MUI_ICON "build/partpit.ico"
!define MUI_UNICON "build/partpit.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "build/yan.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "build/yan.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH FitControl
!define MUI_WELCOMEPAGE_TITLE "$(KARSILA_BASLIK)"
!define MUI_WELCOMEPAGE_TEXT "$(KARSILA)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "$(BITTI_AC)"
!define MUI_FINISHPAGE_TITLE "$(BITTI_BASLIK)"
!define MUI_FINISHPAGE_TEXT "$(BITTI)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
; Windows hangi dildeyse kurulum da o dilde açılır; ikisi de değilse ilk sıradaki İngilizce.
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Turkish"
LangString KARSILA_BASLIK ${LANG_TURKISH} "${AD} kurulumu"
LangString KARSILA_BASLIK ${LANG_ENGLISH} "${AD} setup"
LangString KARSILA ${LANG_TURKISH} "Elektronik malzemelerini, projelerini ve dosyalarını takip etmek için ${AD} bu bilgisayara kurulacak.$\r$\n$\r$\nDaha önce kurduysan kayıtların olduğu gibi kalır, yalnızca uygulama yenilenir.$\r$\n$\r$\nDevam etmek için Kur düğmesine bas."
LangString KARSILA ${LANG_ENGLISH} "${AD} keeps track of your electronics parts, projects and files. It will be installed on this computer.$\r$\n$\r$\nIf you already have it, your records stay as they are and only the app is updated.$\r$\n$\r$\nPress Install to continue."
LangString BITTI_AC ${LANG_TURKISH} "${AD} uygulamasını aç"
LangString BITTI_AC ${LANG_ENGLISH} "Open ${AD}"
LangString BITTI_BASLIK ${LANG_TURKISH} "${AD} kuruldu"
LangString BITTI_BASLIK ${LANG_ENGLISH} "${AD} is installed"
LangString BITTI ${LANG_TURKISH} "Masaüstündeki ve Başlat menüsündeki simgeden açabilirsin."
LangString BITTI ${LANG_ENGLISH} "You can open it from the icon on the desktop or in the Start menu."
LangString ACIK ${LANG_TURKISH} "${AD} şu an açık. Kapatıp Yeniden Dene düğmesine bas."
LangString ACIK ${LANG_ENGLISH} "${AD} is open. Close it and press Retry."
LangString KALSIN ${LANG_TURKISH} "Malzeme kayıtların, projelerin ve sakladığın dosyalar bu bilgisayarda kalsın mı?$\r$\n$\r$\nHayır dersen hepsi kalıcı olarak silinir."
LangString KALSIN ${LANG_ENGLISH} "Keep your parts, projects and stored files on this computer?$\r$\n$\r$\nIf you choose No, all of them are deleted permanently."
LangString EMIN ${LANG_TURKISH} "Bütün kayıtlar ve dosyalar silinecek, geri getirilemez. Emin misin?"
LangString EMIN ${LANG_ENGLISH} "All records and files will be deleted and can’t be recovered. Are you sure?"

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
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(ACIK)" /SD IDCANCEL IDRETRY dene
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
    MessageBox MB_YESNO|MB_ICONQUESTION "$(KALSIN)" /SD IDYES IDYES son
    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "$(EMIN)" /SD IDNO IDNO son
    RMDir /r "$LOCALAPPDATA\Atolyem"
  son:
SectionEnd
