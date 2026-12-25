; Simbah Launcher setup: one file that installs, updates and repairs (same idea as the other Simbah apps).
; Per-user install, no administrator rights. Settings in %APPDATA%\Simbah Launcher are never touched.
; The launcher always opens again when the setup is done (silent or not).
; Switches: /S = silent,
;           /run = started by the launcher to update itself: silent only when its window was not open (see .onInit),
;           /progress "<file>" = write "<percent> <step>" lines for a progress bar.
; Build: makensis -DVERSION=1.1.0 -DSRC=<win-unpacked folder> -DOUT=<setup exe> installer.nsi

Unicode true
RequestExecutionLevel user
ManifestDPIAware true  ; sharp text on a scaled screen (150% on most laptops)
SetCompressor zlib  ; a third larger than lzma, but the launcher is gone for a much shorter time while it updates (solid lzma also wrote every file twice)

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

; The launcher starts its setup with /S. When its window was open, nothing at all was on the screen until the new version
; opened (almost a minute on a laptop): the setup then shows its own window. In the tray or minimized the launcher
; leaves start-hidden.flag, and nothing is shown.
Function .onInit
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/run" $R1
  ${IfNot} ${Errors}
  ${AndIfNot} ${FileExists} "$APPDATA\${APP}\start-hidden.flag"
    SetSilent normal
  ${EndIf}
FunctionEnd

!macro Step PCT TEXT
  SetDetailsPrint both
  DetailPrint "${TEXT}"
  SetDetailsPrint listonly  ; the window shows these steps, not every file and folder
  ${If} $progress != ""
    FileOpen $0 $progress a
    FileSeek $0 0 END
    FileWrite $0 "${PCT} ${TEXT}$\r$\n"
    FileClose $0
  ${EndIf}
!macroend

Section "Install"
  SetDetailsPrint listonly
  SetOutPath "$TEMP"             ; never work from inside the folder that is replaced (Windows would not let it go)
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
    nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${EXE}" /NH | "$SYSDIR\find.exe" /I "${EXE}"'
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
    nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${EXE}" /NH | "$SYSDIR\find.exe" /I "${EXE}"'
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

  ; The old version is moved aside and comes back when the new one cannot be copied (disk full, an antivirus): a failed
  ; update must not leave the PC without a launcher. Program files only: user data lives in %APPDATA%.
  !insertmacro Step 20 "Copying files..."
  ${If} ${FileExists} "$INSTDIR.old\${EXE}"
  ${AndIfNot} ${FileExists} "$INSTDIR\${EXE}"  ; the last setup was cut off halfway (power loss)
    RMDir /r "$INSTDIR"
    Rename "$INSTDIR.old" "$INSTDIR"
  ${EndIf}
  RMDir /r "$INSTDIR.old"
  StrCpy $1 0
  ${DoWhile} ${FileExists} "$INSTDIR\*.*"   ; a file that is still in use for a moment (a process that ends, an antivirus scan): at most 10 s
    Rename "$INSTDIR" "$INSTDIR.old"
    ${IfThen} $1 >= 20 ${|} ${ExitDo} ${|}
    ${IfThen} ${FileExists} "$INSTDIR\*.*" ${|} Sleep 500 ${|}
    IntOp $1 $1 + 1
  ${Loop}
  ${If} ${FileExists} "$INSTDIR\*.*"
    !insertmacro Step 25 "The old version is in use: replacing its files where they are..."
    RMDir /r "$INSTDIR"
  ${EndIf}
  ClearErrors
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  StrCpy $3 0
  ${IfThen} ${Errors} ${|} StrCpy $3 1 ${|}  ; a file that could not be written
  Call ExeIsNew
  ${If} $0 != 1  ; never start (and never leave) a launcher whose exe does not match its files
  ${OrIf} $3 = 1
    Abort        ; see .onInstFailed
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  !insertmacro Step 65 "Creating shortcuts..."
  CreateShortCut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}"
  ReadRegStr $4 HKCU "${UNKEY}" "DisplayVersion"
  ${If} $4 == ""                                   ; first install, or
  ${OrIf} ${FileExists} "$DESKTOP\${APP}.lnk"      ; still there: an icon the user deleted does not come back with every update
    CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"
  ${EndIf}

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

  RMDir /r "$INSTDIR.old"
  !insertmacro Step 100 "Done"
  Exec '"$INSTDIR\${EXE}"'  ; open the launcher again after every install and update
  ${IfNot} ${Silent}       ; this window stays until the launcher's is there: its first start can take a while (an antivirus)
    SetDetailsPrint both
    DetailPrint "Opening ${APP}..."
    ${For} $1 1 120        ; at most 30 s
      Sleep 250
      FindWindow $0 "Chrome_WidgetWin_1" "${APP}"
      System::Call 'user32::IsWindowVisible(p $0) i .r2'
      ${IfThen} $2 <> 0 ${|} ${ExitFor} ${|}
    ${Next}
  ${EndIf}
SectionEnd

; The files could not be copied (also a full disk: NSIS ends the section itself then).
Function .onInstFailed
  SetOutPath "$TEMP"
  !insertmacro Step 100 "Error: the files could not be copied"
  SetErrorLevel 2
  ${If} ${FileExists} "$INSTDIR.old\${EXE}"
    RMDir /r "$INSTDIR"
    Rename "$INSTDIR.old" "$INSTDIR"
    Exec '"$INSTDIR\${EXE}"'
    MessageBox MB_ICONSTOP "${APP} ${VERSION} could not be installed. The version you had was kept.$\r$\n$\r$\nCheck that the disk is not full and that no antivirus blocks it. Then try again."
  ${Else}
    MessageBox MB_ICONSTOP "${APP} could not be installed.$\r$\n$\r$\nCheck that the disk is not full and that no antivirus blocks it. Restart the PC and run this setup again."
  ${EndIf}
FunctionEnd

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
  SetOutPath "$TEMP"
  RMDir /r "$INSTDIR.old"
  RMDir /r "$INSTDIR"
SectionEnd
