; "Open with MECH Office" for every type that the preview shows, and an entry in Settings > Default apps.
; Tauri's own file associations would make the app the default. This only offers it.
!define CAPABILITIES "Software\MECH Office\Capabilities"

!macro MECH_REFRESH_ASSOCIATIONS
  ; SHCNE_ASSOCCHANGED: Explorer reads the list again.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; One icon per kind of file (scripts/gen-file-icons.mjs). The icon of the app only stands for the app itself.
!macro MECH_ADD_KIND PROGID ICON NAME
  WriteRegStr SHCTX "Software\Classes\${PROGID}" "" "${NAME}"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\Application" "ApplicationName" "MECH Office"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\Application" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\DefaultIcon" "" "$INSTDIR\file-icons\file-${ICON}.ico"
  WriteRegStr SHCTX "Software\Classes\${PROGID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
!macroend

!macro MECH_ADD_TYPE EXTENSION PROGID
  WriteRegStr SHCTX "Software\Classes\${EXTENSION}\OpenWithProgids" "${PROGID}" ""
  WriteRegStr SHCTX "${CAPABILITIES}\FileAssociations" "${EXTENSION}" "${PROGID}"
!macroend

!macro MECH_REMOVE_TYPE EXTENSION PROGID
  DeleteRegValue SHCTX "Software\Classes\${EXTENSION}\OpenWithProgids" "${PROGID}"
!macroend

; The same list as in src/windows.rs. The names on the right are public since 0.2.0: Windows keeps them as
; the choice of the user, so they stay as they are.
!macro MECH_EACH_TYPE DO
  !insertmacro ${DO} ".pdf" "MECHOffice.pdf"
  !insertmacro ${DO} ".xlsx" "MECHOffice.sheet"
  !insertmacro ${DO} ".xlsm" "MECHOffice.sheet"
  !insertmacro ${DO} ".xlsb" "MECHOffice.sheet"
  !insertmacro ${DO} ".xls" "MECHOffice.sheet"
  !insertmacro ${DO} ".ods" "MECHOffice.sheet"
  !insertmacro ${DO} ".csv" "MECHOffice.csv"
  !insertmacro ${DO} ".tsv" "MECHOffice.csv"
  !insertmacro ${DO} ".docx" "MECHOffice.word"
  !insertmacro ${DO} ".docm" "MECHOffice.word"
  !insertmacro ${DO} ".dotx" "MECHOffice.word"
  !insertmacro ${DO} ".pptx" "MECHOffice.slides"
  !insertmacro ${DO} ".pptm" "MECHOffice.slides"
  !insertmacro ${DO} ".ppsx" "MECHOffice.slides"
  !insertmacro ${DO} ".md" "MECHOffice.markdown"
  !insertmacro ${DO} ".markdown" "MECHOffice.markdown"
  !insertmacro ${DO} ".txt" "MECHOffice.text"
  !insertmacro ${DO} ".log" "MECHOffice.text"
  !insertmacro ${DO} ".json" "MECHOffice.code"
  !insertmacro ${DO} ".xml" "MECHOffice.code"
  !insertmacro ${DO} ".yml" "MECHOffice.code"
  !insertmacro ${DO} ".yaml" "MECHOffice.code"
  !insertmacro ${DO} ".toml" "MECHOffice.code"
  !insertmacro ${DO} ".ini" "MECHOffice.code"
  !insertmacro ${DO} ".html" "MECHOffice.code"
  !insertmacro ${DO} ".css" "MECHOffice.code"
  !insertmacro ${DO} ".js" "MECHOffice.code"
  !insertmacro ${DO} ".jsx" "MECHOffice.code"
  !insertmacro ${DO} ".ts" "MECHOffice.code"
  !insertmacro ${DO} ".tsx" "MECHOffice.code"
  !insertmacro ${DO} ".py" "MECHOffice.code"
  !insertmacro ${DO} ".rb" "MECHOffice.code"
  !insertmacro ${DO} ".php" "MECHOffice.code"
  !insertmacro ${DO} ".java" "MECHOffice.code"
  !insertmacro ${DO} ".kt" "MECHOffice.code"
  !insertmacro ${DO} ".go" "MECHOffice.code"
  !insertmacro ${DO} ".rs" "MECHOffice.code"
  !insertmacro ${DO} ".swift" "MECHOffice.code"
  !insertmacro ${DO} ".dart" "MECHOffice.code"
  !insertmacro ${DO} ".c" "MECHOffice.code"
  !insertmacro ${DO} ".h" "MECHOffice.code"
  !insertmacro ${DO} ".cpp" "MECHOffice.code"
  !insertmacro ${DO} ".cs" "MECHOffice.code"
  !insertmacro ${DO} ".sql" "MECHOffice.code"
  !insertmacro ${DO} ".sh" "MECHOffice.code"
  !insertmacro ${DO} ".ps1" "MECHOffice.code"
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
  !insertmacro MECH_ADD_KIND "MECHOffice.pdf" "pdf" "PDF document"
  !insertmacro MECH_ADD_KIND "MECHOffice.sheet" "xls" "Spreadsheet"
  !insertmacro MECH_ADD_KIND "MECHOffice.csv" "csv" "Table as text"
  !insertmacro MECH_ADD_KIND "MECHOffice.image" "img" "Image"
  !insertmacro MECH_ADD_KIND "MECHOffice.word" "doc" "Word document"
  !insertmacro MECH_ADD_KIND "MECHOffice.slides" "ppt" "Presentation"
  !insertmacro MECH_ADD_KIND "MECHOffice.markdown" "md" "Markdown document"
  !insertmacro MECH_ADD_KIND "MECHOffice.text" "txt" "Text document"
  !insertmacro MECH_ADD_KIND "MECHOffice.code" "file" "Code"
  ; For types that somebody opens with the app without it being offered.
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\DefaultIcon" "" "$INSTDIR\file-icons\file-file.ico"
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
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.csv"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.image"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.word"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.slides"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.markdown"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.text"
  DeleteRegKey SHCTX "Software\Classes\MECHOffice.code"
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\DefaultIcon"
  DeleteRegKey /ifempty SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "MECH Office"
  DeleteRegKey SHCTX "${CAPABILITIES}"
  DeleteRegKey /ifempty SHCTX "Software\MECH Office"
  !insertmacro MECH_REFRESH_ASSOCIATIONS
!macroend
