@echo off
rem ================================================================
rem  MediaBrowser Windows 启动脚本 (UTF-8 CRLF)
rem ================================================================
chcp 65001 >nul
title MediaBrowser 本地服务

cd /d "%~dp0"

echo ================================================================
echo  正在启动 MediaBrowser 本地 Windows 运行环境...
echo ================================================================

set "PY_CMD="
python --version >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    set "PY_CMD=python"
) else (
    py --version >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        set "PY_CMD=py"
    ) else (
        if exist "C:\Python314\python.exe" (
            set "PY_CMD=C:\Python314\python.exe"
        )
    )
)

if "%PY_CMD%"=="" (
    echo [错误] 未检测到 Python 环境，请确保系统已安装 Python 并加入 PATH。
    echo.
    pause
    exit /b 1
)

%PY_CMD% launch.py %*

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [提示] 服务已停止或异常退出，退出代码: %ERRORLEVEL%
    pause
)
