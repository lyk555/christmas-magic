@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   圣诞魔法已启动: http://localhost:8642
echo   (摄像头需要通过 localhost 打开; 关闭此窗口即停止)
echo.
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep 2; Start-Process 'http://localhost:8642/'"
python server.py 8642
