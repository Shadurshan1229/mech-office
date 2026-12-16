; "Open with MECH Office" for every type that the preview shows, and an entry in Settings > Default apps.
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
  !insertmacro ${DO} ".pptx" "MECHOffice.slides"
  !insertmacro ${DO} ".pptm" "MECHOffice.slides"
  !insertmacro ${DO} ".ppsx" "MECHOffice.slides"
  !insertmacro ${DO} ".md" "MECHOffice.markdown"
  !insertmacro ${DO} ".markdown" "MECHOffice.markdown"
  !insertmacro ${DO} ".txt" "MECHOffice.text"
  !insertmacro ${DO} ".log" "MECHOffice.text"
  !insertmacro ${DO} ".json" "MECHOffice.text"
  !insertmacro ${DO} ".xml" "MECHOffice.text"
  !insertmacro ${DO} ".yml" "MECHOffice.text"
  !insertmacro ${DO} ".yaml" "MECHOffice.text"
  !insertmacro ${DO} ".toml" "MECHOffice.text"
  !insertmacro ${DO} ".ini" "MECHOffice.text"
  !insertmacro ${DO} ".html" "MECHOffice.text"
  !insertmacro ${DO} ".css" "MECHOffice.text"
  !insertmacro ${DO} ".js" "MECHOffice.text"
  !insertmacro ${DO} ".jsx" "MECHOffice.text"
  !insertmacro ${DO} ".ts" "MECHOffice.text"
  !insertmacro ${DO} ".tsx" "MECHOffice.text"
  !insertmacro ${DO} ".py" "MECHOffice.text"
  !insertmacro ${DO} ".rb" "MECHOffice.text"
  !insertmacro ${DO} ".php" "MECHOffice.text"
  !insertmacro ${DO} ".java" "MECHOffice.text"
  !insertmacro ${DO} ".kt" "MECHOffice.text"
  !insertmacro ${DO} ".go" "MECHOffice.text"
  !insertmacro ${DO} ".rs" "MECHOffice.text"
  !insertmacro ${DO} ".swift" "MECHOffice.text"
  !insertmacro ${DO} ".dart" "MECHOffice.text"
  !insertmacro ${DO} ".c" "MECHOffice.text"
  !insertmacro ${DO} ".h" "MECHOffice.text"
  !insertmacro ${DO} ".cpp" "MECHOffice.text"
  !insertmacro ${DO} ".cs" "MECHOffice.text"
  !insertmacro ${DO} ".sql" "MECHOffice.text"
  !insertmacro ${DO} ".sh" "MECHOffice.text"
  !insertmacro ${DO} ".ps1" "MECHOffice.text"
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
  !insertmacro MECH_ADD_KIND "MECHOffice.slides" "Presentation"
  !insertmacro MECH_ADD_KIND "MECHOffice.markdown" "Markdown document"
  !insertmacro MECH_ADD_KIND "MECHOffice.text" "Text or code"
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
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.slides"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.markdown"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.text"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "MECH Office"
  DeleteRegKey SHCTX "${CAPABILITIES}"
  DeleteRegKey /ifempty SHCTX "Software\MECH Office"
  !insertmacro MECH_REFRESH_ASSOCIATIONS
!macroend
