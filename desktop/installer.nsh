!macro customInstall
  ; Escape backslashes in $INSTDIR\resources\native-host.cmd for JSON
  StrCpy $R0 "$INSTDIR\resources\native-host.cmd"
  StrCpy $R1 ""
  StrCpy $R2 0
  StrLen $R3 $R0
  pm169_esc_loop:
    IntCmp $R2 $R3 pm169_esc_done pm169_esc_char pm169_esc_done
  pm169_esc_char:
    StrCpy $R4 $R0 1 $R2
    StrCmp $R4 "\" pm169_esc_bs pm169_esc_keep
  pm169_esc_bs:
    StrCpy $R1 "$R1\\"
    Goto pm169_esc_next
  pm169_esc_keep:
    StrCpy $R1 "$R1$R4"
  pm169_esc_next:
    IntOp $R2 $R2 + 1
    Goto pm169_esc_loop
  pm169_esc_done:

  ; Write Chrome/Edge Native Messaging host manifest (HKCU — no admin rights needed)
  FileOpen $0 "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.json" w
  FileWrite $0 '{"name":"com.onaltiyadokuz.passwordmanager","description":"169 Password Manager Native Messaging Host","path":"$R1","type":"stdio","allowed_origins":["chrome-extension://*/"]}'
  FileClose $0

  ; Write Firefox Native Messaging host manifest
  FileOpen $0 "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.firefox.json" w
  FileWrite $0 '{"name":"com.onaltiyadokuz.passwordmanager","description":"169 Password Manager Native Messaging Host","path":"$R1","type":"stdio","allowed_extensions":["password-manager@example.com"]}'
  FileClose $0

  WriteRegStr HKCU "Software\Google\Chrome\NativeMessagingHosts\com.onaltiyadokuz.passwordmanager" "" "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.json"
  WriteRegStr HKCU "Software\Microsoft\Edge\NativeMessagingHosts\com.onaltiyadokuz.passwordmanager" "" "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.json"
  WriteRegStr HKCU "Software\Mozilla\NativeMessagingHosts\com.onaltiyadokuz.passwordmanager" "" "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.firefox.json"

  ; v1.2.2: a silent in-app update (/S --updated) skips the finish page, so relaunch the app natively here.
  ; StartApp (electron-builder common.nsh) = StdUtils.ExecShellAsUser -> runs as the logged-in user even if
  ; the installer was elevated for a per-machine install, and passes --updated. No external shell involved.
  ; The assisted installer's own silent auto-run only triggers with --force-run, which the updater does not pass,
  ; so the app is started exactly once.
  ${If} ${Silent}
    Sleep 1500
    ; Same launch as electron-builder's StartApp macro (StdUtils.ExecShellAsUser on $launchLink), inlined because the
    ; StartApp macro declares a global Var and cannot be inserted twice.
    ${If} ${isUpdated}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${Else}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Google\Chrome\NativeMessagingHosts\com.onaltiyadokuz.passwordmanager"
  DeleteRegKey HKCU "Software\Microsoft\Edge\NativeMessagingHosts\com.onaltiyadokuz.passwordmanager"
  DeleteRegKey HKCU "Software\Mozilla\NativeMessagingHosts\com.onaltiyadokuz.passwordmanager"
  Delete "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.json"
  Delete "$INSTDIR\resources\com.onaltiyadokuz.passwordmanager.firefox.json"
!macroend
