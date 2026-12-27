; Match the final path component, not a substring such as DeskBandit-backup.
!macro useAppDirectory
  Push $0
  StrCpy $0 "$INSTDIR" 1 -1
  ${If} $0 == "\"
    StrCpy $INSTDIR "$INSTDIR" -1
  ${EndIf}
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "${APP_FILENAME}"
    StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
  ${EndIf}
  Pop $0
!macroend

; Run after NSIS commits the directory field, then skip this invisible page.
!macro customPageAfterChangeDir
  Page custom prepareAppDirectory
  Function prepareAppDirectory
    !insertmacro useAppDirectory
    Abort
  FunctionEnd
!macroend

; Silent installs skip all page callbacks, including the directory page.
!macro customInit
  ${If} ${Silent}
    !insertmacro useAppDirectory
  ${EndIf}
!macroend
