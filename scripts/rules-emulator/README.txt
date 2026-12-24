Firestore rules checks on the LOCAL emulator (never the live project). Run from the project root:

  $env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"; $env:Path="$env:JAVA_HOME\bin;$env:Path"
  copy firestore.rules + a firebase.json {"firestore":{"rules":"firestore.rules"},"emulators":{"firestore":{"port":8085},"ui":{"enabled":false}}}
  into an empty scratch folder, cd there, set $env:PM_ROOT to the project root, then (one script per run — they share today's counter):
  npx -y firebase-tools@latest emulators:exec --only firestore --project demo-pm169 "node <project>\scripts\rules-emulator\admins.mjs"
  npx -y firebase-tools@latest emulators:exec --only firestore --project demo-pm169 "node <project>\scripts\rules-emulator\access.mjs"

admins.mjs (v1.2.46, 25 checks): owners make admins; promoted admins manage members/invites/beta requests only.
access.mjs (v1.2.45, 16 checks): public beta request, one per address, 30 a day, counter admins-only.
reset.mjs (v1.2.55, 21 checks): e-mail reset key copy readable only 1-25 h after a server-stamped request; cancel; 24 h untouchable old-wrapping copy (prevMaster). Copy it into the scratch folder and run it from there (node reset-check.mjs).
