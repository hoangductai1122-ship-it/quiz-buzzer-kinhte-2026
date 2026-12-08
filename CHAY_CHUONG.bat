@echo off
chcp 65001 >nul
title Khoi dong He thong Chuong Thi Dau (Quiz Buzzer Pro)
pushd "%~dp0"

echo ==============================================================
echo   HE THONG RUNG CHUONG GIANH QUYEN TRA LOI (QUIZ BUZZER PRO)
echo ==============================================================
echo.

:: 1. Kiem tra Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    if exist "C:\Program Files\nodejs\node.exe" (
        set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"
    )
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [!] May tinh cua ban chua cai dat Node.js.
    echo [*] Dang tu dong tai va cai dat Node.js LTS qua Windows Winget...
    echo     ^(Vui long bam YES neu Windows hoi quyen cai dat^)
    echo.
    winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    if exist "C:\Program Files\nodejs\node.exe" (
        set "PATH=C:\Program Files\nodejs;%APPDATA%\npm;%PATH%"
    ) else (
        echo.
        echo [X] Khong the tu dong cai Node.js. Dang mo trang chu https://nodejs.org ...
        echo     Hay tai ban LTS, cai xong roi nhay dup lai vao file CHAY_CHUONG.bat nay nhe!
        start https://nodejs.org/
        pause
        exit /b 1
    )
)

for /f "delims=" %%v in ('node -v') do echo [OK] Da tim thay Node.js %%v

:: 2. Cai dat thu vien Backend neu chua co
if not exist "server\node_modules" (
    echo.
    echo [1/2] Dang cai dat thu vien Backend ^(chi mat ~15 giay o lan dau tien^)...
    pushd server
    call npm install
    if %errorlevel% neq 0 (
        echo [X] Loi khi cai thu vien server!
        popd
        pause
        exit /b 1
    )
    popd
)

:: 3. Cai dat thu vien Frontend neu chua co
if not exist "client\node_modules" (
    echo.
    echo [2/2] Dang cai dat thu vien Giao dien React ^(chi mat ~30 giay o lan dau tien^)...
    pushd client
    call npm install
    if %errorlevel% neq 0 (
        echo [X] Loi khi cai thu vien client!
        popd
        pause
        exit /b 1
    )
    popd
)

:: 4. Khoi dong Backend Server + Frontend va tu dong mo trinh duyet
echo.
echo [*] Dang khoi dong Server thoi gian thuc ^(cong 3001^) va Giao dien ^(cong 5173^)...
start "Quiz Buzzer - Backend Server (Khong tat cua so nay)" /D "%~dp0server" cmd /k "npm start"

:: Doi 3 giay roi tu dong mo trinh duyet vao trang chu
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:5173"

echo [*] Trinh duyet se tu dong mo http://localhost:5173 sau giay lat!
echo     ^(Giu nguyen cua so nay trong suot qua trinh su dung chuong^)
echo.
pushd client
call npm run dev
popd
pause
