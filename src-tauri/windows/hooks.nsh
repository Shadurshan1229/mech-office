; "Open with MECH Office" for PDFs, spreadsheets and images, and an entry in Settings > Default apps.
; Tauri's own file associations would make the app the default. This only offers it.
!define CAPABILITIES "Software\MECH Office\Capabilities"

!macro MECH_REFRESH_ASSOCIATIONS
  ; SHCNE_ASSOCCHANGED: Explorer reads the list again.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro MECH_ADD_KIND PROGID NAME
  WriteRegStr SHCTX "Software\Classes\${PROGID}" "" "${NAME}"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\Application" "ApplicationName" "MECH Office"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
!macroend

!macro MECH_ADD_TYPE EXTENSION PROGID
  WriteRegStr SHCTX "Software\Classes\${EXTENSION}\OpenWithProgids" "${PROGID}" ""
  WriteRegStr SHCTX "${CAPABILITIES}\FileAssociations" "${EXTENSION}" "${PROGID}"
!macroend

!macro MECH_REMOVE_TYPE EXTENSION PROGID
  DeleteRegValue SHCTX "Software\Classes\${EXTENSION}\OpenWithProgids" "${PROGID}"
!macroend

; The same list as in src/windows.rs.
!macro MECH_EACH_TYPE DO
  !insertmacro ${DO} ".pdf" "MECHOffice.pdf"
  !insertmacro ${DO} ".xlsx" "MECHOffice.sheet"
  !insertmacro ${DO} ".xlsm" "MECHOffice.sheet"
  !insertmacro ${DO} ".xlsb" "MECHOffice.sheet"
  !insertmacro ${DO} ".xls" "MECHOffice.sheet"
  !insertmacro ${DO} ".ods" "MECHOffice.sheet"
  !insertmacro ${DO} ".csv" "MECHOffice.sheet"
  !insertmacro ${DO} ".tsv" "MECHOffice.sheet"
  !insertmacro ${DO} ".png" "MECHOffice.image"
  !insertmacro ${DO} ".jpg" "MECHOffice.image"
  !insertmacro ${DO} ".jpeg" "MECHOffice.image"
  !insertmacro ${DO} ".gif" "MECHOffice.image"
  !insertmacro ${DO} ".webp" "MECHOffice.image"
  !insertmacro ${DO} ".bmp" "MECHOffice.image"
  !insertmacro ${DO} ".avif" "MECHOffice.image"
  !insertmacro ${DO} ".svg" "MECHOffice.image"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro MECH_ADD_KIND "MECHOffice.pdf" "PDF document"
  !insertmacro MECH_ADD_KIND "MECHOffice.sheet" "Spreadsheet"
  !insertmacro MECH_ADD_KIND "MECHOffice.image" "Image"
  !insertmacro MECH_EACH_TYPE MECH_ADD_TYPE
  WriteRegStr SHCTX "${CAPABILITIES}" "ApplicationName" "MECH Office"
  WriteRegStr SHCTX "${CAPABILITIES}" "ApplicationDescription" "PDF tools and a quick file preview that run on your own computer"
  WriteRegStr SHCTX "Software\RegisteredApplications" "MECH Office" "${CAPABILITIES}"
  !insertmacro MECH_REFRESH_ASSOCIATIONS
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro MECH_EACH_TYPE MECH_REMOVE_TYPE
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.pdf"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.sheet"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.image"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "MECH Office"
  DeleteRegKey SHCTX "${CAPABILITIES}"
  DeleteRegKey /ifempty SHCTX "Software\MECH Office"
  !insertmacro MECH_REFRESH_ASSOCIATIONS
!macroend
