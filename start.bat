@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title AI 虚拟教师 - 本地演示服务

where py.exe >nul 2>&1
if not errorlevel 1 (
    py -3 serve.py
) else (
    python serve.py
)
if errorlevel 1 (
    echo.
    echo 课堂服务未能启动。请确认当前电脑已安装 Python 3。
    pause
)
