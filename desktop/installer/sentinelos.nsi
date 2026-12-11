; SentinelOS Windows installer. Built with makensis by desktop/make-installer.mjs.
; Installs for the current user (no administrator rights needed), like the electron-builder default.
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
RequestExecutionLevel user

!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !error "VERSION not defined"
!endif
!ifndef SRC
  !error "SRC not defined"
!endif
!ifndef OUT
  !error "OUT not defined"
!endif

!define APP "SentinelOS"
!define EXE "SentinelOS.exe"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"

Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
BrandingText "${APP} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} ${VERSION} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Latif Naderi"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 Latif Naderi. MIT License."

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${__FILEDIR__}\welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${__FILEDIR__}\header.bmp"
!define MUI_WELCOMEPAGE_TITLE "Install SentinelOS ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "SentinelOS monitors the computers you look after and helps you fix them, from this PC.$\r$\n$\r$\nIt installs for your Windows user only and doesn't need administrator rights. Your data stays on this computer."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open SentinelOS"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${LICENSE_FILE}"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; Ask a running SentinelOS to quit (it stops its database cleanly), then make sure it has gone.
!macro StopApp
  DetailPrint "Closing SentinelOS if it is running..."
  nsExec::Exec 'taskkill /IM ${EXE} /T'
  Sleep 4000
  nsExec::Exec 'taskkill /IM ${EXE} /T /F'
  ; Its database can outlive it and keep files locked: stop it cleanly, then make sure nothing
  ; run from this folder is still running. Only processes started from $INSTDIR are touched.
  IfFileExists "$INSTDIR\resources\pgsql\bin\pg_ctl.exe" 0 +3
    DetailPrint "Stopping the SentinelOS database..."
    nsExec::Exec '"$INSTDIR\resources\pgsql\bin\pg_ctl.exe" stop -D "$APPDATA\SentinelOS\data\pgdata" -m fast -w -t 20'
  nsExec::Exec `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = '$INSTDIR\'; Get-Process | Where-Object { $$_.Path -and $$_.Path.StartsWith($$d, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1"`
  Sleep 1000
!macroend

Section "SentinelOS" Main
  SectionIn RO
  !insertmacro StopApp
  SetOutPath "$INSTDIR"
  ; Replace the program files completely. Your data in %APPDATA%\SentinelOS is not touched.
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall SentinelOS.exe"

  CreateDirectory "$SMPROGRAMS"
  CreateShortcut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}"
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"

  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Latif Naderi"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall SentinelOS.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "URLInfoAbout" "https://github.com/user-741/SentinelOS"
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  !insertmacro StopApp
  ; Remove "start when I sign in" if it was turned on.
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP}"
  Delete "$SMPROGRAMS\${APP}.lnk"
  Delete "$DESKTOP\${APP}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP}"
  ; Your devices, alerts, tickets and settings stay in %APPDATA%\SentinelOS so a reinstall keeps them.
SectionEnd
