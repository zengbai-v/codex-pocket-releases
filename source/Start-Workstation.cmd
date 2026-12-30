@echo off
powershell.exe -NoProfile -File "%~dp0Pocket.ps1" run
if errorlevel 1 pause
