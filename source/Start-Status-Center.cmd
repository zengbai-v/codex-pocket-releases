@echo off
powershell.exe -NoProfile -File "%~dp0Pocket.ps1" hud
if errorlevel 1 pause
