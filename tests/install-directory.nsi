; Compile with makensis tests\install-directory.nsi and run out\test-install-directory.exe.
; Check the real installer macro without installing anything or writing to the registry.
Unicode true
Name "DeskBandit directory checks"
OutFile "..\out\test-install-directory.exe"
RequestExecutionLevel user
SilentInstall silent
!define APP_FILENAME "DeskBandit"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "..\scripts\installer.nsh"

!macro checkPath input expected code
  StrCpy $INSTDIR "${input}"
  !insertmacro useAppDirectory
  !insertmacro useAppDirectory
  ${If} $INSTDIR != "${expected}"
    SetErrorLevel ${code}
    Quit
  ${EndIf}
!macroend

Section
  !insertmacro checkPath "E:\软件" "E:\软件\DeskBandit" 1
  !insertmacro checkPath "E:\软件\DeskBandit" "E:\软件\DeskBandit" 2
  !insertmacro checkPath "E:\DeskBandit-backup\应用" "E:\DeskBandit-backup\应用\DeskBandit" 3
  !insertmacro checkPath "E:\软件\deskbandit\" "E:\软件\deskbandit" 4
  !insertmacro checkPath "E:\" "E:\DeskBandit" 5
  SetErrorLevel 0
SectionEnd
