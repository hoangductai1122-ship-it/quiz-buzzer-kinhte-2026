@echo off
chcp 65001 >nul
title Quiz Buzzer Pro - Che do Online 4G / Moi Mang Wi-Fi
pushd "%~dp0"

if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"
)
if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" (
    set "PATH=C:\Program Files (x86)\cloudflared;%PATH%"
)
if exist "C:\Program Files\cloudflared\cloudflared.exe" (
    set "PATH=C:\Program Files\cloudflared;%PATH%"
)

echo ======================================================================
echo   CHE DO QUET QR MOI MANG (4G / 5G / WI-FI TRUONG HOC / CONG TY)
echo ======================================================================
echo.

if not exist "server\node_modules" (
    echo [*] Dang cai thu vien server...
    pushd server
    call npm install
    popd
)
if not exist "client\node_modules" (
    echo [*] Dang cai thu vien client...
    pushd client
    call npm install
    popd
)

echo [1/2] Dang dong goi giao dien React...
pushd client
call npm run build
if %errorlevel% neq 0 (
    echo [X] Loi khi build giao dien!
    popd
    pause
    exit /b 1
)
popd

echo [2/2] Dang mo duong truyen HTTPS cong khai ^(tu dong chuyen kenh neu bi gioi han 429^)...
pushd server
node online.js
popd
pause
