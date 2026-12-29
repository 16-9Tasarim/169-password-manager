@echo off
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\169 Password Manager.exe" "%~dp0native-host.cjs" %*
