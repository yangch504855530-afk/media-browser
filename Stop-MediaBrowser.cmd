@echo off
rem ================================================================
rem  MediaBrowser Windows 停止脚本 (UTF-8 CRLF)
rem ================================================================
chcp 65001 >nul
title MediaBrowser 停止服务

cd /d "%~dp0"
echo [MediaBrowser] 正在停止本地服务...

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8768" ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F /T >nul 2>&1
    echo 已停止端口 8768 上的进程 [PID: %%a]
)

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8766" ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F /T >nul 2>&1
    echo 已停止端口 8766 上的进程 [PID: %%a]
)

if exist runtime\server.pid (
    del /q runtime\server.pid >nul 2>&1
)

echo 完成。
ping -n 3 127.0.0.1 >nul
