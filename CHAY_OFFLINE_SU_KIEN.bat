@echo off
chcp 65001 >nul
title QUIZ BUZZER PRO - CHE DO SU KIEN OFFLINE (100% KHONG CAN INTERNET)
pushd "%~dp0"

if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"
)

echo ======================================================================
echo   CHE DO SU KIEN OFFLINE - NHIN LAI KINH TE 2026 (GAME ON)
echo   - Chay 100%% Offline khong can Internet (chi dung 1 cong 3001)
echo   - Ma phong co dinh: KT2026
echo   - Tu dong luu diem ra o cung ^& Tu khoi dong lai neu co su co
echo ======================================================================
echo.

:: 1. Neu chua build ban giao dien tinh thi tu dong build
if not exist "client\dist\index.html" (
    echo [*] Dang dong goi ban giao dien Offline...
    pushd client
    call npm run build
    popd
)

:: 2. Don sach tien trinh cu tren cong 3001 neu con chay ngam
for /f "tokens=5" %%p in ('netstat -ano ^| findstr :3001 ^| findstr LISTENING') do (
    taskkill /F /PID %%p >nul 2>&1
)

:: 3. Tu dong mo trinh duyet Host 1 lan sau 2 giay
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3001/host"

echo [*] HUONG DAN KET NOI 4 DIEN THOAI BTC ^(KHONG CAN MANG INTERNET^):
echo     Cach A: Bat "Mobile Hotspot" ^(Phat song Wi-Fi^) ngay tren Laptop Windows nay
echo             -^> 4 dien thoai BTC bat Wi-Fi cua Laptop va quet Ma QR ^(IP co dinh 192.168.137.1^).
echo     Cach B: Cam 1 cuc Router Wi-Fi roi ^(khong can cam day mang Internet^)
echo             -^> Laptop + 4 dien thoai cung bat vao cuc Wi-Fi do va quet Ma QR.
echo.
echo [*] Link gan co dinh vao OBS Studio tren Laptop nay:
echo     http://localhost:3001/obs?room=KT2026
echo.
echo [!] GIU NGUYEN CUA SO NAY TRONG SUOT BUOI THI ^(He thong tu bao ve ^& luu diem^).
echo ======================================================================

pushd server
:watchdog
node index.js
echo.
echo [!] Server vua tam dung, dang tu dong khoi phuc lai ngay lap tuc ^(diem so duoc giu nguyen^)...
timeout /t 1 /nobreak >nul
goto watchdog
