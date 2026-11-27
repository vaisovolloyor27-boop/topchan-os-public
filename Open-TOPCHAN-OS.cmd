@echo off
setlocal
set "TOPCHAN_LAUNCH_ROOT=%~dp0"
set "TOPCHAN_LAUNCH_MODE=%~1"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -Command "& ([scriptblock]::Create([IO.File]::ReadAllText((Join-Path $env:TOPCHAN_LAUNCH_ROOT 'server\open-windows.ps1'))))"
if errorlevel 1 (
    if /i not "%~1"=="--check" pause
    exit /b 1
)
