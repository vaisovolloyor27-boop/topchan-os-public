@echo off
setlocal
set "TOPCHAN_LAUNCH_REAL=1"
call "%~dp0Open-TOPCHAN-OS.cmd" %*
exit /b %errorlevel%
