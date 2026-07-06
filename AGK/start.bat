@echo off
cd /d "%~dp0"

if not exist "dist\main.js" (
    echo Building project first...
    call npm run build
)

echo Loading environment variables from .env...
for /f "usebackq tokens=*" %%a in (".env") do set "%%a"

echo.
echo Starting Autonomous Gateway Kernel...
echo   API:      POST /v1/chat/completions
echo   Models:   GET /v1/models
echo   Datasets: GET /v1/datasets
echo   Health:   GET /health
echo.
node dist/main.js

pause
