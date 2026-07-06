@echo off
title AGK + Claude Code
echo ============================================
echo   Autonomous Gateway Kernel + Claude Code
echo ============================================
echo.

REM Load API keys from .env (skip comments and blank lines)
for /f "usebackq tokens=1,* delims==" %%A in (`.env`) do (
    set "line=%%A"
    if not "!line:~0,1!"=="#" if not "!line!"=="" set "%%A=%%B"
)

echo [1/2] Starting AGK server on port 8080...
start "AGK Server" cmd /k "cd /d "%~dp0" && npm run dev"

echo Waiting for server to initialize...
timeout /t 5 /nobreak >nul

curl -s http://localhost:8080/health >nul 2>&1
if %errorlevel% neq 0 (
    echo Server not ready yet, waiting 5 more seconds...
    timeout /t 5 /nobreak >nul
)

echo [2/2] Launching Claude Code through AGK...
echo.
echo   Backend:  http://localhost:8080
echo   Model:    agk/agk
echo.
claude --settings "{\"env\":{\"ANTHROPIC_BASE_URL\":\"http://localhost:8080\",\"ANTHROPIC_AUTH_TOKEN\":\"agk\",\"ANTHROPIC_API_KEY\":\"\",\"CLAUDE_CODE_ATTRIBUTION_HEADER\":\"0\",\"CLAUDE_CODE_ENABLE_TELEMETRY\":\"0\"}}" --model agk/agk --bare --exclude-dynamic-system-prompt-sections %*
