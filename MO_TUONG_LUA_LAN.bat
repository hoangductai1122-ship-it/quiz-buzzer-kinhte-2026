@echo off
chcp 65001 >nul
title Mo Tuong Lua Windows cho Chuong Thi Dau LAN

:: Tu dong xin quyen Administrator neu chua co
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo [*] Dang xin quyen Administrator de mo cong 5173 va 3001 tren Windows Firewall...
    powershell -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo [*] Dang mo cong TCP 5173 va 3001 tren Windows Defender Firewall...
netsh advfirewall firewall delete rule name="Quiz Buzzer LAN" >nul 2>&1
netsh advfirewall firewall add rule name="Quiz Buzzer LAN" dir=in action=allow protocol=TCP localport=5173,3001 profile=any

echo.
echo [OK] Da mo cong 5173 va 3001 thanh cong!
echo      Bay gio dien thoai cung mang Wi-Fi (hoac Hotspot) co the truy cap IP LAN cua may tinh.
echo.
pause
