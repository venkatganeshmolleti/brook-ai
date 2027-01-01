@echo off
title BROOK v3.0 — Desktop App Mode
cd /d "%~dp0"

REM Start secure local bridge server in background if port 8766 is not listening
powershell -NoProfile -Command "if (-not (Test-NetConnection -ComputerName 127.0.0.1 -Port 8766 -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Process python -ArgumentList 'brook_server.py' -WorkingDirectory '%~dp0' -WindowStyle Minimized }"
timeout /t 2 /nobreak >nul

REM Prefer Edge or Chrome frameless app window (looks like a native desktop app!)
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=http://127.0.0.1:8766 --window-size=1320,860
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=http://127.0.0.1:8766 --window-size=1320,860
) else (
    start "" "http://127.0.0.1:8766"
)
