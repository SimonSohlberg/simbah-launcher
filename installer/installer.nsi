; Simbah Launcher setup: one file that installs, updates and repairs (same idea as the other Simbah apps).
; Per-user install, no administrator rights. Settings in %APPDATA%\Simbah Launcher are never touched.
; The launcher always opens again when the setup is done (silent or not). /run is still accepted (older launchers pass it).
; Switches: /S = silent,
;           /progress "<file>" = write "<percent> <step>" lines for a progress bar.
; Build: makensis -DVERSION=1.1.0 -DSRC=<win-unpacked folder> -DOUT=<setup exe> installer.nsi

Unicode true
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define APP "Simbah Launcher"
!define EXE "Simbah Launcher.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
BrandingText "${APP} ${VERSION}"
ShowInstDetails nevershow
AutoCloseWindow true  ; no finish page: the setup closes and the launcher opens

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "${APP} Setup"
VIAddVersionKey "CompanyName" "Simbah"
VIAddVersionKey "LegalCopyright" "Simbah"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var progress

!macro Step PCT TEXT
  DetailPrint "${TEXT}"
  ${If} $progress != ""
    FileOpen $0 $progress a
    FileSeek $0 0 END
    FileWrite $0 "${PCT} ${TEXT}$\r$\n"
    FileClose $0
  ${EndIf}
!macroend

Section "Install"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/progress" $progress
  ${If} ${Errors}
    StrCpy $progress ""
  ${EndIf}

  ; An app is installing or updating in the launcher: wait for it (at most 15 minutes) before closing the launcher.
  ; A lock left by a launcher that crashed (none runs now) is not waited for.
  StrCpy $1 0
  ${DoWhile} ${FileExists} "$APPDATA\${APP}\busy.lock"
    nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${EXE}" /NH | find /I "${EXE}"'
    Pop $0
    Pop $2
    ${If} $0 != 0
      Delete "$APPDATA\${APP}\busy.lock"
      ${ExitDo}
    ${EndIf}
    ${If} $1 = 0
      !insertmacro Step 2 "Waiting for app updates to finish..."
    ${EndIf}
    Sleep 1000
    IntOp $1 $1 + 1
    ${IfThen} $1 >= 900 ${|} ${ExitDo} ${|}
  ${Loop}

  !insertmacro Step 5 "Closing ${APP}..."
  ; No /T: an older launcher started this setup as its own child, and /T would end the setup too.
  ; The apps keep running: the launcher closes them only when the user quits it. The flag file tells the launcher
  ; that this close is an update (also when the setup was started by hand), so it must not close the apps.
  CreateDirectory "$APPDATA\${APP}"
  FileOpen $0 "$APPDATA\${APP}\self-update.flag" w
  FileClose $0
  nsExec::Exec 'taskkill /IM "${EXE}"'
  StrCpy $1 0
  ${Do}
    nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${EXE}" /NH | find /I "${EXE}"'
    Pop $0
    Pop $2
    ${If} $0 != 0
      ${Break}  ; closed
    ${EndIf}
    Sleep 500
    IntOp $1 $1 + 1
  ${LoopUntil} $1 >= 16
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Sleep 500

  ; The exe can stay locked after taskkill (still exiting, an antivirus scan, a launcher we may not close).
  ; A silent install then skipped it without a word, and the old exe next to the new Electron files crashed
  ; at every start ("Version mismatch between V8 binary and snapshot"). Wait for it, else move it aside:
  ; a running .exe can be renamed, only not overwritten.
  !insertmacro Step 15 "Waiting for ${EXE} to close..."
  Call WaitExeFree
  ${If} $0 != 1
    Delete "$INSTDIR\${EXE}.old"
    Rename "$INSTDIR\${EXE}" "$INSTDIR\${EXE}.old"
    Delete /REBOOTOK "$INSTDIR\${EXE}.old"
  ${EndIf}

  !insertmacro Step 20 "Copying files..."
  RMDir /r "$INSTDIR"            ; program files only: user data lives in %APPDATA%
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  Call ExeIsNew
  ${If} $0 != 1  ; never start (and never leave) a launcher whose exe does not match its files
    !insertmacro Step 100 "Error: ${EXE} could not be replaced"
    MessageBox MB_ICONSTOP "${EXE} could not be replaced, so ${APP} would not start.$\r$\n$\r$\nRestart the PC and run this setup again."
    SetErrorLevel 2
    Quit
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  !insertmacro Step 65 "Creating shortcuts..."
  CreateShortCut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"

  !insertmacro Step 85 "Registering app..."
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Simbah"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $1 $2 $3
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" $1

  !insertmacro Step 100 "Done"
  Exec '"$INSTDIR\${EXE}"'  ; open the launcher again after every install and update
SectionEnd

; $0 = 1 when the exe is gone or can be written (tries up to 20 s, closing the launcher again in between).
Function WaitExeFree
  StrCpy $1 0
  ${Do}
    StrCpy $0 1
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      ${Break}
    ${EndIf}
    ClearErrors
    FileOpen $2 "$INSTDIR\${EXE}" a
    ${IfNot} ${Errors}
      FileClose $2
      ${Break}
    ${EndIf}
    StrCpy $0 0
    nsExec::Exec 'taskkill /IM "${EXE}" /F'
    Sleep 500
    IntOp $1 $1 + 1
  ${LoopUntil} $1 >= 40
FunctionEnd

; $0 = 1 when the installed exe is the one in this setup (same file version, read when the setup was built).
Function ExeIsNew
  StrCpy $0 0
  GetDLLVersionLocal "${SRC}/${EXE}" $R2 $R3
  ClearErrors
  GetDLLVersion "$INSTDIR\${EXE}" $R0 $R1
  ${IfNot} ${Errors}
  ${AndIf} $R0 = $R2
  ${AndIf} $R1 = $R3
    StrCpy $0 1
  ${EndIf}
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "${EXE}" /T /F'
  Sleep 500
  Delete "$SMPROGRAMS\${APP}.lnk"
  Delete "$DESKTOP\${APP}.lnk"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "SimbahLauncher"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP}"
  RMDir /r "$INSTDIR"
SectionEnd
