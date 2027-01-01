@echo off
title BROOK Soul King Neural OS v2.5
cd /d "%~dp0"
echo Starting BROOK secure local bridge on http://127.0.0.1:8766 ...
start "" "http://127.0.0.1:8766"
python brook_server.py
pause
