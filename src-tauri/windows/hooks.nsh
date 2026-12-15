; "Open with MECH Office" for PDFs, and an entry in Settings > Default apps.
; Tauri's own file associations would make the app the default for .pdf. This only offers it.
!define PDF_PROGID "MECHOffice.pdf"
!define CAPABILITIES "Software\MECH Office\Capabilities"

!macro MECH_REFRESH_ASSOCIATIONS
  ; SHCNE_ASSOCCHANGED: Explorer reads the list again.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}" "" "PDF document"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\Application" "ApplicationName" "MECH Office"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}" ""
  WriteRegStr SHCTX "${CAPABILITIES}" "ApplicationName" "MECH Office"
  WriteRegStr SHCTX "${CAPABILITIES}" "ApplicationDescription" "PDF tools that run on your own computer"
  WriteRegStr SHCTX "${CAPABILITIES}\FileAssociations" ".pdf" "${PDF_PROGID}"
  WriteRegStr SHCTX "Software\RegisteredApplications" "MECH Office" "${CAPABILITIES}"
  !insertmacro MECH_REFRESH_ASSOCIATIONS
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\${PDF_PROGID}"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "MECH Office"
  DeleteRegKey SHCTX "${CAPABILITIES}"
  DeleteRegKey /ifempty SHCTX "Software\MECH Office"
  !insertmacro MECH_REFRESH_ASSOCIATIONS
!macroend
