@echo off
rem 打开网页版：令牌每次都可能变，所以不在快捷方式里写死。
setlocal
set "TOKEN_FILE=%ProgramData%\SevenStation.Core\token.txt"
if not exist "%TOKEN_FILE%" (
    echo 尚未生成访问令牌，请先确认 Seven Station Core 服务已启动。
    pause
    exit /b 1
)
set "TOKEN="
set /p TOKEN=<"%TOKEN_FILE%"
start "" "http://127.0.0.1:8787/?token=%TOKEN%"
