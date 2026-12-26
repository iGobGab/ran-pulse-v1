@echo off
chcp 65001 >nul
title RAN Pulse - 1-Click Refresh and Start Server
pushd "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File ".\scripts\restart-server.ps1" %*
set "EXIT_CODE=%ERRORLEVEL%"
popd
exit /b %EXIT_CODE%
